import { translateHtml } from '@/i18n/translate';

// Fiche d'intervention (HTML imprimable, archivée dans le stockage) : terminaux 20XX et MOBI.
// Générée à la fin de l'intervention (signatures sur place) ou à la validation à distance.

export const escapeHtml = (value = '') =>
  String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const typeLabelOf = (type) => (type === 'curative' ? 'Curative' : 'Préventive');

// Signataire côté agence : chef d'agence (20XX, MOBI) ou guichetière (MOBI).
const SIGNATAIRE_TEXTS = {
  chef_agence: {
    roleLabel: "Chef d'agence",
    signatureTitle: "Signature du chef d'agence",
    heroText: `Document de cloture et de validation croisee entre le technicien de maintenance
              et le chef d'agence pour confirmer l'intervention realisee.`,
  },
  guichetiere: {
    roleLabel: 'Guichetière',
    signatureTitle: 'Signature de la guichetière',
    heroText: "Document de cloture et de validation croisee entre le technicien de maintenance et la guichetière pour confirmer l'intervention realisee.",
  },
};

/**
 * @param p { interventions?: [{ sousEnsemble, typeLabel|typeIntervention, codeLabel|code, detailValue, remplacementValue, commentaire }],
 *   typeLabel, codeLabel, validationDate, detailLabel, detailValue, remplacementValue, commentValue, validationState,
 *   technicienName, techMatricule, chefAgenceName, chefRef, agenceNom, terminalRef, sousEnsemble, techSig, chefSig,
 *   photos?: [url], signataireRole?: 'chef_agence' | 'guichetiere' }
 */
export function buildFicheInterventionHtml(p) {
  const validationItems = p.interventions?.length ? p.interventions : [{
    sousEnsemble: p.sousEnsemble,
    typeLabel: p.typeLabel,
    codeLabel: p.codeLabel,
    detailValue: p.detailValue,
    remplacementValue: p.remplacementValue,
    commentaire: p.commentValue,
  }];
  const {
    typeLabel, codeLabel, validationDate, detailLabel, detailValue, remplacementValue, commentValue, validationState,
    technicienName, techMatricule, chefAgenceName, chefRef, agenceNom, terminalRef, sousEnsemble, techSig, chefSig,
  } = p;
  const photoList = p.photos || [];
  const { roleLabel, signatureTitle, heroText } = SIGNATAIRE_TEXTS[p.signataireRole] || SIGNATAIRE_TEXTS.chef_agence;
  const interventionRows = validationItems.map((item, index) => `
              <tr>
                <td>${index + 1}</td>
                <td>${escapeHtml(item.sousEnsemble || 'N/A')}</td>
                <td>${escapeHtml(item.typeLabel || typeLabelOf(item.typeIntervention))}</td>
                <td>${escapeHtml(item.codeLabel || item.code || 'N/A')}</td>
                <td>${escapeHtml(item.detailValue || 'N/A')}</td>
                <td>${escapeHtml(item.remplacementValue || 'Aucun remplacement')}</td>
                <td>${escapeHtml(item.commentaire || 'Aucun commentaire')}</td>
              </tr>
            `).join('');

    return translateHtml(`<!doctype html>
<html lang="fr">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Validation intervention maintenance</title>
    <style>
      @page {
        size: A4;
        margin: 10mm;
      }

      * {
        box-sizing: border-box;
      }

      html, body {
        margin: 0;
        padding: 0;
        background: #eef3f8;
        color: #0f172a;
        font-family: "Segoe UI", Arial, sans-serif;
        font-size: 13px;
        -webkit-print-color-adjust: exact;
        print-color-adjust: exact;
      }

      body {
        padding: 14px;
      }

      .page {
        max-width: 860px;
        margin: 0 auto;
        background: #ffffff;
        border: 1px solid #d7e0ea;
        border-radius: 16px;
        overflow: hidden;
        box-shadow: 0 12px 32px rgba(15, 23, 42, 0.10);
      }

      .hero {
        padding: 16px 20px;
        background:
          radial-gradient(circle at top right, rgba(14, 165, 233, 0.18), transparent 26%),
          linear-gradient(135deg, #0f766e 0%, #14532d 100%);
        color: #ffffff;
      }

      .hero-top {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        margin-bottom: 12px;
      }

      .brand {
        font-size: 10px;
        font-weight: 700;
        letter-spacing: 0.22em;
        text-transform: uppercase;
        opacity: 0.92;
      }

      .status-badge {
        display: inline-flex;
        align-items: center;
        border: 1px solid rgba(255, 255, 255, 0.28);
        border-radius: 999px;
        padding: 4px 10px;
        font-size: 11px;
        font-weight: 700;
        background: rgba(255, 255, 255, 0.14);
      }

      .hero-grid {
        display: grid;
        grid-template-columns: 1.5fr 1fr;
        gap: 14px;
        align-items: center;
      }

      .eyebrow {
        margin: 0 0 4px;
        font-size: 10px;
        font-weight: 700;
        letter-spacing: 0.18em;
        text-transform: uppercase;
        opacity: 0.80;
      }

      .hero-title {
        margin: 0;
        font-size: 20px;
        line-height: 1.15;
        letter-spacing: -0.01em;
      }

      .hero-subtitle {
        margin: 6px 0 0;
        font-size: 11px;
        line-height: 1.55;
        color: rgba(255, 255, 255, 0.82);
      }

      .hero-meta {
        display: grid;
        gap: 6px;
      }

      .hero-meta-card {
        border-radius: 10px;
        padding: 7px 11px;
        background: rgba(255, 255, 255, 0.12);
        border: 1px solid rgba(255, 255, 255, 0.18);
      }

      .hero-meta-label {
        display: block;
        margin-bottom: 2px;
        font-size: 9px;
        text-transform: uppercase;
        letter-spacing: 0.12em;
        color: rgba(255, 255, 255, 0.75);
      }

      .hero-meta-value {
        font-size: 12px;
        font-weight: 700;
        color: #ffffff;
      }

      .content {
        padding: 16px 20px 20px;
      }

      .summary-grid {
        display: grid;
        grid-template-columns: repeat(4, minmax(0, 1fr));
        gap: 8px;
        margin-bottom: 14px;
      }

      .summary-card {
        border: 1px solid #dbe5ef;
        border-radius: 12px;
        padding: 10px 12px;
        background: linear-gradient(180deg, #ffffff 0%, #f8fbff 100%);
      }

      .summary-label {
        margin: 0 0 4px;
        font-size: 9px;
        font-weight: 700;
        letter-spacing: 0.12em;
        text-transform: uppercase;
        color: #64748b;
      }

      .summary-value {
        margin: 0;
        font-size: 13px;
        font-weight: 700;
        line-height: 1.35;
        color: #0f172a;
      }

      .layout {
        display: grid;
        grid-template-columns: 1.42fr 0.98fr;
        gap: 12px;
        margin-bottom: 12px;
      }

      .panel {
        border: 1px solid #dbe5ef;
        border-radius: 14px;
        padding: 14px;
        background: #ffffff;
      }

      .panel-title {
        margin: 0 0 2px;
        font-size: 14px;
        font-weight: 700;
        color: #0f766e;
      }

      .panel-subtitle {
        margin: 0 0 10px;
        font-size: 11px;
        line-height: 1.5;
        color: #64748b;
      }

      .info-grid {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 8px;
      }

      .info-card {
        border: 1px solid #dbe5ef;
        border-radius: 10px;
        padding: 9px 11px;
        background: #f8fafc;
      }

      .info-card.wide {
        grid-column: 1 / -1;
      }

      .info-label {
        margin: 0 0 3px;
        font-size: 9px;
        font-weight: 700;
        letter-spacing: 0.12em;
        text-transform: uppercase;
        color: #64748b;
      }

      .info-value {
        margin: 0;
        font-size: 13px;
        font-weight: 700;
        line-height: 1.45;
        color: #0f172a;
      }

      .participants {
        display: grid;
        gap: 8px;
      }

      .participant {
        border: 1px solid #dbe5ef;
        border-radius: 10px;
        padding: 9px 12px;
        background: #f8fafc;
      }

      .participant-role {
        margin: 0 0 3px;
        font-size: 9px;
        font-weight: 700;
        letter-spacing: 0.12em;
        text-transform: uppercase;
        color: #64748b;
      }

      .participant-name {
        margin: 0;
        font-size: 13px;
        font-weight: 700;
        color: #0f172a;
      }

      .participant-meta {
        margin: 2px 0 0;
        font-size: 11px;
        color: #64748b;
      }

      .participant-state {
        margin-top: 6px;
        display: inline-flex;
        border-radius: 999px;
        padding: 3px 8px;
        font-size: 10px;
        font-weight: 700;
        background: #dcfce7;
        color: #166534;
      }

      .participant-state.pending {
        background: #fef3c7;
        color: #92400e;
      }

      .detail-panel {
        margin-bottom: 12px;
      }

      .signatures {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 12px;
      }

      .signature-box {
        border: 1px solid #dbe5ef;
        border-radius: 14px;
        padding: 12px;
        background: linear-gradient(180deg, #ffffff 0%, #f9fbfd 100%);
        min-height: 160px;
      }

      .signature-title {
        margin: 0 0 2px;
        font-size: 13px;
        font-weight: 700;
        color: #0f766e;
      }

      .signature-subtitle {
        margin: 0 0 8px;
        font-size: 11px;
        color: #64748b;
      }

      .signature-visual {
        min-height: 120px;
        border: 1px dashed #cbd5e1;
        border-radius: 10px;
        background: #ffffff;
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 8px;
      }

      .signature-visual img {
        display: block;
        width: 100%;
        max-height: 104px;
        object-fit: contain;
      }

      .signature-line {
        margin-top: 10px;
        padding-top: 8px;
        border-top: 1px solid #cbd5e1;
      }

      .signature-line .name {
        margin: 0;
        font-size: 12px;
        font-weight: 700;
        color: #0f172a;
      }

      .signature-line .role {
        margin: 2px 0 0;
        font-size: 11px;
        color: #64748b;
      }

      .footer {
        margin-top: 12px;
        display: flex;
        justify-content: space-between;
        gap: 12px;
        border-top: 1px solid #e2e8f0;
        padding-top: 10px;
        font-size: 10px;
        color: #64748b;
      }

      .intervention-table {
        width: 100%;
        table-layout: fixed;
        border-collapse: collapse;
        overflow: hidden;
        border-radius: 12px;
        border: 1px solid #dbe5ef;
        font-size: 11px;
      }

      .intervention-table th,
      .intervention-table td {
        border-bottom: 1px solid #e2e8f0;
        padding: 8px;
        text-align: left;
        vertical-align: top;
        word-break: break-word;
        overflow-wrap: anywhere;
      }

      .intervention-table th {
        background: #f1f5f9;
        color: #475569;
        font-size: 9px;
        font-weight: 700;
        letter-spacing: 0.12em;
        text-transform: uppercase;
      }

      .intervention-table tr:last-child td {
        border-bottom: 0;
      }

      @media print {
        body {
          padding: 0;
          background: #ffffff;
        }

        .page {
          border: none;
          border-radius: 0;
          box-shadow: none;
        }
      }
    </style>
  </head>
  <body>
    <div class="page">
      <div class="hero">
        <div class="hero-top">
          <div class="brand">GPDV</div>
          <div class="status-badge">${escapeHtml(validationState)}</div>
        </div>

        <div class="hero-grid">
          <div>
            <p class="eyebrow">Maintenance Terminaux</p>
            <h1 class="hero-title">Fiche de Validation d'Intervention</h1>
            <p class="hero-subtitle">
              ${heroText}
            </p>
          </div>

          <div class="hero-meta">
            <div class="hero-meta-card">
              <span class="hero-meta-label">Date de generation</span>
              <div class="hero-meta-value">${escapeHtml(validationDate)}</div>
            </div>
            <div class="hero-meta-card">
              <span class="hero-meta-label">Agence / Terminal</span>
              <div class="hero-meta-value">${escapeHtml(agenceNom)} / ${escapeHtml(terminalRef)}</div>
            </div>
          </div>
        </div>
      </div>

      <div class="content">
        <div class="summary-grid">
          <div class="summary-card">
            <p class="summary-label">Type</p>
            <p class="summary-value">${escapeHtml(typeLabel)}</p>
          </div>
          <div class="summary-card">
            <p class="summary-label">Sous-ensemble</p>
            <p class="summary-value">${escapeHtml(sousEnsemble)}</p>
          </div>
          <div class="summary-card">
            <p class="summary-label">Code</p>
            <p class="summary-value">${escapeHtml(codeLabel)}</p>
          </div>
          <div class="summary-card">
            <p class="summary-label">Remplacement</p>
            <p class="summary-value">${escapeHtml(remplacementValue)}</p>
          </div>
        </div>

        <div class="layout">
          <div class="panel">
            <h2 class="panel-title">Contexte technique</h2>
            <p class="panel-subtitle">Synthese de l'intervention effectuee sur le terminal et le sous-ensemble concernes.</p>

            <div class="info-grid">
              <div class="info-card">
                <p class="info-label">Agence</p>
                <p class="info-value">${escapeHtml(agenceNom)}</p>
              </div>
              <div class="info-card">
                <p class="info-label">Terminal</p>
                <p class="info-value">${escapeHtml(terminalRef)}</p>
              </div>
              <div class="info-card">
                <p class="info-label">${escapeHtml(detailLabel)}</p>
                <p class="info-value">${escapeHtml(detailValue)}</p>
              </div>
              <div class="info-card">
                <p class="info-label">Date de validation</p>
                <p class="info-value">${escapeHtml(validationDate)}</p>
              </div>
              <div class="info-card wide">
                <p class="info-label">Commentaire</p>
                <p class="info-value">${escapeHtml(commentValue)}</p>
              </div>
            </div>
          </div>

          <div class="panel">
            <h2 class="panel-title">Acteurs de validation</h2>
            <p class="panel-subtitle">Responsables identifies pour la cloture et l'approbation de la fiche.</p>

            <div class="participants">
              <div class="participant">
                <p class="participant-role">Technicien</p>
                <p class="participant-name">${escapeHtml(technicienName)}</p>
                <p class="participant-meta">${escapeHtml(techMatricule)}</p>
                <div class="participant-state">Signature recueillie</div>
              </div>

              <div class="participant">
                <p class="participant-role">${escapeHtml(roleLabel)}</p>
                <p class="participant-name">${escapeHtml(chefAgenceName)}</p>
                <p class="participant-meta">${escapeHtml(chefRef)}</p>
                <div class="participant-state">Signature recueillie</div>
              </div>
            </div>
          </div>
        </div>

        <div class="panel detail-panel">
          <h2 class="panel-title">Interventions realisees</h2>
          <p class="panel-subtitle">Une ligne est archivee par sous-ensemble traite sur le terminal.</p>
          <table class="intervention-table">
            <thead>
              <tr>
                <th>#</th>
                <th>Sous-ensemble</th>
                <th>Type</th>
                <th>Code</th>
                <th>Detail</th>
                <th>Remplacement</th>
                <th>Commentaire</th>
              </tr>
            </thead>
            <tbody>
              ${interventionRows || '<tr><td colspan="7">Aucune intervention detaillee.</td></tr>'}
            </tbody>
          </table>
        </div>

        ${photoList.length ? `<div class="panel detail-panel">
          <h2 class="panel-title">Photos</h2>
          <p class="panel-subtitle">${photoList.length} photo(s) jointe(s) a l'intervention.</p>
          <div style="display:flex;flex-wrap:wrap;gap:8px;">
            ${photoList.map((url, index) => `<img src="${escapeHtml(url)}" alt="Photo ${index + 1}" style="height:150px;max-width:48%;object-fit:contain;border:1px solid #cbd5e1;border-radius:8px;" />`).join('')}
          </div>
        </div>` : ''}

        <div class="panel detail-panel">
          <h2 class="panel-title">Validation et signatures</h2>
          <p class="panel-subtitle">Les deux parties ci-dessous confirment la conformite des informations portees sur cette fiche.</p>

          <div class="signatures">
            <div class="signature-box">
              <h3 class="signature-title">Signature du technicien</h3>
              <p class="signature-subtitle">Confirmation de la realisation de l'intervention</p>
              <div class="signature-visual">
                ${techSig ? `<img src="${techSig}" alt="Signature technicien" />` : '<span style="font-size:12px;color:#94a3b8;">Signature non disponible</span>'}
              </div>
              <div class="signature-line">
                <p class="name">${escapeHtml(technicienName)}</p>
                <p class="role">Technicien de maintenance</p>
              </div>
            </div>

            <div class="signature-box">
              <h3 class="signature-title">${escapeHtml(signatureTitle)}</h3>
              <p class="signature-subtitle">Approbation de la cloture et validation terrain</p>
              <div class="signature-visual">
                ${chefSig ? `<img src="${chefSig}" alt="${escapeHtml(signatureTitle)}" />` : '<span style="font-size:12px;color:#94a3b8;">Signature non disponible</span>'}
              </div>
              <div class="signature-line">
                <p class="name">${escapeHtml(chefAgenceName)}</p>
                <p class="role">${escapeHtml(roleLabel)}</p>
              </div>
            </div>
          </div>
        </div>

        <div class="footer">
          <span>GPDV - Maintenance Terminaux</span>
          <span>Fiche de validation generee automatiquement</span>
        </div>
      </div>
    </div>
  </body>
</html>`);
}
