import { Check, Loader2 } from 'lucide-react';
import type { ServerView } from '../../types';
import { ModalBackdrop } from '../ModalBackdrop';

type Progress = NonNullable<ServerView['installProgress']>;

const STEPS = ['1. Archive', '2. Mods', '3. Scan & Config', '4. Mod Loader'];
const STEP_OF_STAGE: Record<string, number> = { archive: 0, overrides: 1, mods: 1, scan: 2 };

/** The four steps of a modpack installation with the current one highlighted. */
function InstallSteps({ stage }: { stage: string }) {
  const current = STEP_OF_STAGE[stage] ?? 3;
  return (
    <div
      style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
        gap: 6,
        margin: '14px 0',
      }}
    >
      {STEPS.map((label, idx) => {
        const done = idx < current;
        const active = idx === current;
        return (
          <div
            key={label}
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 5,
              padding: 6,
              borderRadius: 6,
              fontSize: 11.5,
              fontWeight: 700,
              background: done
                ? 'rgba(38,184,50,0.2)'
                : active
                ? 'rgba(14,165,233,0.22)'
                : 'rgba(255,255,255,0.05)',
              color: done ? '#4ade80' : active ? '#38bdf8' : '#9ca3af',
              border: active ? '1px solid rgba(56,189,248,0.5)' : '1px solid transparent',
            }}
          >
            {done ? <Check size={12} /> : active ? <Loader2 size={12} className="spin" /> : null}
            <span>{label}</span>
          </div>
        );
      })}
    </div>
  );
}

interface ModpackInstallModalProps {
  title: string;
  uploading: boolean;
  progress: Progress | null | undefined;
  log: string[];
}

/** Covers the page while a modpack chosen here is being installed. */
export function ModpackInstallModal({ title, uploading, progress, log }: ModpackInstallModalProps) {
  const stage = progress?.stage ?? 'archive';
  const pct = Math.max(2, Math.min(100, progress?.percent ?? 3));
  const currentMsg =
    progress?.message ??
    (uploading ? `Uploading "${title}"...` : `Connecting & preparing "${title}"...`);

  return (
    <ModalBackdrop style={{ zIndex: 1200 }}>
      <div
        className="modal-card"
        style={{
          maxWidth: 540,
          width: '92vw',
          background: '#181b20',
          color: '#f3f4f6',
          border: '1px solid rgba(38,184,50,0.4)',
          padding: 22,
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
            marginBottom: 14,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
            <Loader2 size={22} className="spin" color="#26b832" style={{ flexShrink: 0 }} />
            <div style={{ minWidth: 0 }}>
              <div
                style={{
                  fontSize: 11.5,
                  textTransform: 'uppercase',
                  letterSpacing: '0.07em',
                  color: '#4ade80',
                  fontWeight: 800,
                }}
              >
                Installing Modpack
              </div>
              <div
                style={{
                  fontSize: 16,
                  fontWeight: 800,
                  color: '#ffffff',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                {title}
              </div>
            </div>
          </div>
          <span style={{ fontSize: 22, fontWeight: 800, color: '#4ade80' }}>
            {pct}%
          </span>
        </div>

        <div
          className="progress-track"
          style={{ height: 10, borderRadius: 999, overflow: 'hidden', marginBottom: 14 }}
        >
          <div
            className="progress-fill"
            style={{ width: `${pct}%`, transition: 'width 200ms ease' }}
          />
        </div>

        <InstallSteps stage={stage} />

        <div
          style={{
            background: '#101216',
            border: '1px solid rgba(255,255,255,0.08)',
            borderRadius: 8,
            padding: '10px 12px',
            fontFamily: 'Consolas, monospace',
            fontSize: 12,
            lineHeight: 1.55,
            color: '#cbd5e1',
            maxHeight: 150,
            overflowY: 'auto',
          }}
        >
          <div style={{ color: '#4ade80', fontWeight: 700, marginBottom: 4 }}>
            ▶ {currentMsg}
          </div>
          {log
            .filter((l) => l !== currentMsg)
            .slice(-5)
            .map((line, i) => (
              <div key={i} style={{ color: '#9ca3af', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                ✓ {line}
              </div>
            ))}
        </div>

        <div style={{ marginTop: 10, fontSize: 12, color: '#9ca3af', textAlign: 'center' }}>
          MCSOA will automatically install the matching mod loader &amp; disable client-only mods.
        </div>
      </div>
    </ModalBackdrop>
  );
}

/** Progress of any installation running on the server, whoever started it. */
export function InstallProgressCard({ progress }: { progress: Progress }) {
  const { stage } = progress;
  const pct = Math.max(0, Math.min(100, progress.percent));
  const isModpackFlow = stage in STEP_OF_STAGE;

  return (
    <div
      style={{
        background: '#181b20',
        color: '#fff',
        borderRadius: 10,
        padding: 18,
        marginBottom: 20,
        border: '1px solid rgba(38,184,50,0.35)',
        boxShadow: '0 8px 24px rgba(0,0,0,0.22)',
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          marginBottom: 10,
          gap: 12,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
          <Loader2 size={18} className="spin" color="#26b832" style={{ flexShrink: 0 }} />
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: 12, textTransform: 'uppercase', letterSpacing: '0.06em', color: '#4ade80', fontWeight: 700 }}>
              {isModpackFlow ? 'Installing Modpack' : 'Installing Server Software'}
            </div>
            <div style={{ fontSize: 14, fontWeight: 600, color: '#f3f4f6', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {progress.message}
            </div>
          </div>
        </div>
        <span style={{ fontSize: 18, fontWeight: 800, color: '#4ade80', flexShrink: 0 }}>
          {pct}%
        </span>
      </div>

      <div className="progress-track" style={{ height: 10, borderRadius: 999, overflow: 'hidden' }}>
        <div
          className="progress-fill"
          style={{ width: `${pct}%`, transition: 'width 220ms ease' }}
        />
      </div>

      {isModpackFlow && <InstallSteps stage={stage} />}
    </div>
  );
}
