// Edge Function : notification SMS du parieur (paiement de gain) via Twilio.
//
// Rôle :
//   À partir d'un identifiant de demande et d'un évènement de workflow,
//   recharge la demande côté serveur (source de vérité), construit le message
//   approprié, l'envoie par SMS via l'API Twilio, puis journalise le résultat
//   dans la table paiement_gain_sms_notifications.
//
// Sécurité :
//   1. L'appelant doit posséder un JWT Supabase valide (utilisateur connecté).
//   2. Les secrets Twilio et la service_role ne vivent QUE côté serveur.
//
// Corps attendu (POST JSON) :
//   { "demandeId": <number>, "event": <étape> }
//   Étapes : submitted, chef_validated, regional_validated, general_validated, authorized, rejected, paid.
//   Paramètres → Notification SMS (app_settings/sms_parieur) : étape active ou non, texte du message
//   avec variables {prenom} {nom} {montant} {code} {agence}. Sans réglage : seuls authorized,
//   rejected et paid sont envoyés, avec les messages ci-dessous.
//
// Variables d'environnement requises :
//   SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY   (déjà fournies par Supabase)
//   TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN                         (compte Twilio)
//   TWILIO_FROM            → numéro expéditeur (ex: +1xxxxxxxxxx) OU
//   TWILIO_MESSAGING_SID   → Messaging Service SID (alternative à TWILIO_FROM)
//   SMS_DEFAULT_COUNTRY_CODE (optionnel, défaut "+226") → préfixe ajouté aux
//                          numéros locaux saisis sans indicatif international.
//
// Déploiement :
//   supabase functions deploy notify-parieur-sms
//   supabase secrets set TWILIO_ACCOUNT_SID=... TWILIO_AUTH_TOKEN=... TWILIO_FROM=+1...

import { createClient } from "npm:@supabase/supabase-js@2";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const VALID_EVENTS = [
  "submitted", "chef_validated", "regional_validated", "general_validated", "authorized", "rejected", "paid",
] as const;
// Actives sans réglage (comportement historique).
const DEFAULT_ACTIVE: SmsEvent[] = ["authorized", "rejected", "paid"];
type SmsEvent = (typeof VALID_EVENTS)[number];

function jsonResponse(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
  });
}

// Normalise un numéro local vers le format E.164 attendu par Twilio.
// - garde les numéros déjà au format international (+...)
// - sinon ajoute l'indicatif pays par défaut, en retirant un éventuel 0 initial.
function normalizePhone(raw: string, defaultCountryCode: string): string | null {
  if (!raw) return null;
  let value = String(raw).trim().replace(/[\s().-]/g, "");
  if (!value) return null;

  if (value.startsWith("+")) {
    return /^\+\d{6,15}$/.test(value) ? value : null;
  }
  if (value.startsWith("00")) {
    value = "+" + value.slice(2);
    return /^\+\d{6,15}$/.test(value) ? value : null;
  }
  // Numéro local : on retire un 0 de tête puis on préfixe l'indicatif pays.
  value = value.replace(/^0+/, "");
  const candidate = `${defaultCountryCode}${value}`;
  return /^\+\d{6,15}$/.test(candidate) ? candidate : null;
}

function formatAmount(amount: unknown, english: boolean): string {
  const numeric = Number(amount ?? 0);
  if (!Number.isFinite(numeric)) return String(amount ?? "");
  return `${numeric.toLocaleString(english ? "en-GB" : "fr-FR")} F CFA`;
}

// Langue du client : app_settings/app_language (Paramètres → Langue), français par défaut.
function buildMessage(event: SmsEvent, demande: Record<string, any>, english: boolean): string {
  const prenom = demande.prenomGagnant ? String(demande.prenomGagnant).trim() : "";
  const civilite = prenom ? `${prenom}, ` : "";
  const montant = formatAmount(demande.montantGain, english);
  const code = demande.codeDemande || "";
  const agence = demande.agencePaiementNom || (english ? "designated" : "l'agence désignée");

  if (english) {
    switch (event) {
      case "submitted":
        return `${civilite}your win payout request of ${montant} (request ${code}) has been registered. It is being validated.`;
      case "chef_validated":
        return `${civilite}your win payout request ${code} has been approved by your branch. It continues its validation process.`;
      case "regional_validated":
        return `${civilite}your win payout request ${code} has been approved by the regional management.`;
      case "general_validated":
        return `${civilite}your win payout request ${code} has been approved by the general management.`;
      case "authorized":
        return (
          `${civilite}your win of ${montant} (request ${code}) is authorised. ` +
          `You can collect your payment at the ${agence} branch. ` +
          `Please bring your ID document and your ticket.`
        );
      case "paid":
        return (
          `${civilite}your win of ${montant} (request ${code}) has been paid ` +
          `at the ${agence} branch. Thank you for your trust.`
        );
      case "rejected":
        return (
          `${civilite}your win payout request ${code} could not be approved. ` +
          `Please contact your branch for more information.`
        );
    }
  }

  switch (event) {
    case "submitted":
      return `${civilite}votre demande de paiement de gain de ${montant} (demande ${code}) a bien été enregistrée. Elle est en cours de validation.`;
    case "chef_validated":
      return `${civilite}votre demande de paiement de gain ${code} a été validée par votre agence. Elle poursuit son circuit de validation.`;
    case "regional_validated":
      return `${civilite}votre demande de paiement de gain ${code} a été validée par la direction régionale.`;
    case "general_validated":
      return `${civilite}votre demande de paiement de gain ${code} a été validée par la direction générale.`;
    case "authorized":
      return (
        `${civilite}votre gain de ${montant} (demande ${code}) est autorisé. ` +
        `Vous pouvez vous faire payer à l'agence ${agence}. ` +
        `Munissez-vous de votre pièce d'identité et de votre ticket.`
      );
    case "paid":
      return (
        `${civilite}le paiement de votre gain de ${montant} (demande ${code}) a bien été effectué ` +
        `à l'agence ${agence}. Merci de votre confiance.`
      );
    case "rejected":
      return (
        `${civilite}votre demande de paiement de gain ${code} n'a pas pu être validée. ` +
        `Veuillez vous rapprocher de votre agence pour plus d'informations.`
      );
  }
}

// Message personnalisé : variables {prenom} {nom} {montant} {code} {agence} remplacées.
function renderTemplate(template: string, demande: Record<string, any>, english: boolean): string {
  const values: Record<string, string> = {
    prenom: demande.prenomGagnant ? String(demande.prenomGagnant).trim() : "",
    nom: demande.nomGagnant ? String(demande.nomGagnant).trim() : "",
    montant: formatAmount(demande.montantGain, english),
    code: demande.codeDemande || "",
    agence: demande.agencePaiementNom || (english ? "designated" : "désignée"),
  };
  return String(template)
    .replace(/\{(\w+)\}/g, (match, key) => (key in values ? values[key] : match))
    .replace(/^\s*,\s*/, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

async function sendTwilioSms(params: {
  accountSid: string;
  authToken: string;
  to: string;
  body: string;
  from?: string;
  messagingServiceSid?: string;
}): Promise<{ ok: boolean; sid?: string; error?: string }> {
  const endpoint = `https://api.twilio.com/2010-04-01/Accounts/${params.accountSid}/Messages.json`;
  const form = new URLSearchParams();
  form.set("To", params.to);
  form.set("Body", params.body);
  if (params.messagingServiceSid) {
    form.set("MessagingServiceSid", params.messagingServiceSid);
  } else if (params.from) {
    form.set("From", params.from);
  }

  const authHeader = "Basic " + btoa(`${params.accountSid}:${params.authToken}`);
  const resp = await fetch(endpoint, {
    method: "POST",
    headers: {
      Authorization: authHeader,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: form.toString(),
  });

  const payload = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    return { ok: false, error: payload?.message || `Twilio HTTP ${resp.status}` };
  }
  return { ok: true, sid: payload?.sid };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
  if (req.method !== "POST") return jsonResponse({ error: "Method not allowed" }, 405);

  try {
    const SUPABASE_URL = Deno.env.get("SUPABASE_URL");
    const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY");
    const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!SUPABASE_URL || !SUPABASE_ANON_KEY || !SUPABASE_SERVICE_ROLE_KEY) {
      return jsonResponse({ error: "Edge Function mal configurée : variables Supabase manquantes." }, 500);
    }

    // 1) Authentification de l'appelant ------------------------------------
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) return jsonResponse({ error: "Authorization header manquant" }, 401);

    const callerClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: { user: caller }, error: callerErr } = await callerClient.auth.getUser();
    if (callerErr || !caller) return jsonResponse({ error: "Session invalide" }, 401);

    // 2) Validation de l'entrée --------------------------------------------
    const body = await req.json().catch(() => null);
    const demandeId = body?.demandeId;
    const event = body?.event as SmsEvent;
    if (!demandeId) return jsonResponse({ error: "demandeId requis" }, 400);
    if (!VALID_EVENTS.includes(event)) {
      return jsonResponse({ error: `event invalide (attendu: ${VALID_EVENTS.join(", ")})` }, 400);
    }

    const adminClient = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);

    // 3) Rechargement de la demande (source de vérité) ---------------------
    const { data: demande, error: demandeErr } = await adminClient
      .from("demandes_paiement_gain")
      .select(
        'id, "codeDemande", "montantGain", "prenomGagnant", "nomGagnant", ' +
          '"telephoneGagnant", "agencePaiementNom"',
      )
      .eq("id", demandeId)
      .maybeSingle();

    if (demandeErr) return jsonResponse({ error: demandeErr.message }, 400);
    if (!demande) return jsonResponse({ error: "Demande introuvable" }, 404);

    const { data: settingRows } = await adminClient
      .from("app_settings").select("key, value").in("key", ["app_language", "sms_parieur"]);
    const settingOf = (key: string) => (settingRows || []).find((row: any) => row.key === key)?.value;
    const english = settingOf("app_language")?.language === "en";
    // Étape active ? (Paramètres → Notification SMS ; sinon comportement historique.)
    const step = settingOf("sms_parieur")?.etapes?.[event];
    const active = typeof step?.actif === "boolean" ? step.actif : DEFAULT_ACTIVE.includes(event);
    if (!active) return jsonResponse({ ok: false, skipped: true, reason: "disabled" });
    const custom = typeof step?.message === "string" && step.message.trim() ? step.message : null;
    const message = custom ? renderTemplate(custom, demande, english) : buildMessage(event, demande, english);
    const defaultCountryCode = Deno.env.get("SMS_DEFAULT_COUNTRY_CODE") || "+226";
    const toNumber = normalizePhone(demande.telephoneGagnant || "", defaultCountryCode);

    const logRow = {
      demandeId: demande.id,
      codeDemande: demande.codeDemande,
      event,
      destinataire: toNumber,
      message,
    };

    // Pas de numéro exploitable → on journalise "skipped" sans échouer l'appel.
    if (!toNumber) {
      await adminClient.from("paiement_gain_sms_notifications").insert({
        ...logRow,
        statut: "skipped",
        error: "Numéro de téléphone du gagnant absent ou invalide.",
      });
      return jsonResponse({ ok: false, skipped: true, reason: "no_phone" });
    }

    // 4) Envoi via Twilio --------------------------------------------------
    const TWILIO_ACCOUNT_SID = Deno.env.get("TWILIO_ACCOUNT_SID");
    const TWILIO_AUTH_TOKEN = Deno.env.get("TWILIO_AUTH_TOKEN");
    const TWILIO_FROM = Deno.env.get("TWILIO_FROM");
    const TWILIO_MESSAGING_SID = Deno.env.get("TWILIO_MESSAGING_SID");

    if (!TWILIO_ACCOUNT_SID || !TWILIO_AUTH_TOKEN || (!TWILIO_FROM && !TWILIO_MESSAGING_SID)) {
      await adminClient.from("paiement_gain_sms_notifications").insert({
        ...logRow,
        statut: "failed",
        error: "Configuration Twilio incomplète (SID/token/expéditeur manquants).",
      });
      return jsonResponse({ error: "Configuration Twilio incomplète côté serveur." }, 500);
    }

    const result = await sendTwilioSms({
      accountSid: TWILIO_ACCOUNT_SID,
      authToken: TWILIO_AUTH_TOKEN,
      to: toNumber,
      body: message,
      from: TWILIO_FROM,
      messagingServiceSid: TWILIO_MESSAGING_SID,
    });

    await adminClient.from("paiement_gain_sms_notifications").insert({
      ...logRow,
      statut: result.ok ? "sent" : "failed",
      provider_sid: result.sid || null,
      error: result.ok ? null : result.error,
    });

    if (!result.ok) {
      return jsonResponse({ ok: false, error: result.error }, 502);
    }
    return jsonResponse({ ok: true, sid: result.sid });
  } catch (err) {
    const errorMessage = err instanceof Error ? err.message : String(err);
    console.error("notify-parieur-sms error:", errorMessage);
    return jsonResponse({ error: errorMessage }, 500);
  }
});
