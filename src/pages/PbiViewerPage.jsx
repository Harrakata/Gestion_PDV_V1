import { useEffect } from 'react';
import { supabase } from '@/lib/supabaseClient';
import { useFeature, useClient } from '@/hooks/useFeatureFlags';
import { t } from '@/i18n/translate';
import { createPowerBiReportsRepository } from '@/features/powerbi/powerBiReportsRepository';
import { isPowerBiUrl } from '@/features/powerbi/powerBiReportsModel';

const DEFAULT_URL = 'https://app.powerbi.com/view?r=eyJrIjoiMTMzN2MxNGQtYjcxMy00NWM0LWE3ZGUtMzMxYjA1YWJkMGU0IiwidCI6IjZmNTc4MTczLTJlNGUtNGQ4Ni1hZTU1LWQ2MmFmYTcwYzkyMCIsImMiOjh9';

const PbiViewerPage = () => {
  // Fonctionnalité Power BI (multi-tenant) : si désactivée pour ce client, ne pas rediriger.
  const powerBiEnabled = useFeature('powerbi');
  const client = useClient();

  useEffect(() => {
    if (!powerBiEnabled) {
      document.title = t('Fonctionnalité désactivée');
      return;
    }
    document.title = t(`Rapport BI ${client.displayName}`);
    // ?rapport=<id> : ce rapport ; sinon le premier déclaré (Paramètres → Rapports Power BI).
    const requested = new URLSearchParams(window.location.search).get('rapport');
    createPowerBiReportsRepository(supabase).load()
      .catch(() => [])
      .then((reports) => {
        const report = reports.find((item) => item.id === requested) || reports[0];
        const link = report?.webUrl || report?.iframeUrl;
        window.location.replace(link && isPowerBiUrl(link) ? link : DEFAULT_URL);
      });
  }, [powerBiEnabled, client.displayName]);

  if (!powerBiEnabled) {
    return (
      <div style={{
        width: '100vw', height: '100vh', display: 'flex',
        flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
        background: '#f8fafc', gap: 12, padding: 24, textAlign: 'center',
      }}>
        <p style={{ color: '#0f172a', fontSize: 18, fontWeight: 600, margin: 0 }}>
          Rapports Power BI désactivés
        </p>
        <p style={{ color: '#475569', fontSize: 14, margin: 0 }}>
          Cette fonctionnalité n'est pas activée pour ce client.
        </p>
      </div>
    );
  }

  return (
    <div style={{
      width: '100vw', height: '100vh', display: 'flex',
      flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
      background: '#f8fafc', gap: 16,
    }}>
      <div style={{
        width: 48, height: 48, border: '4px solid #0078D4',
        borderTopColor: 'transparent', borderRadius: '50%',
        animation: 'spin 0.8s linear infinite',
      }} />
      <p style={{ color: '#475569', fontSize: 15, margin: 0 }}>Chargement du rapport…</p>
      <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
    </div>
  );
};

export default PbiViewerPage;
