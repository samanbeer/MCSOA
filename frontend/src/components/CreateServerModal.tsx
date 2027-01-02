import { Info, Loader2, Plus, Smartphone, Unlock, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '../api';
import { ConnectionCheck } from './ConnectionCheck';
import type { ServerView, SoftwareId, SoftwareInfo, SoftwareVersion } from '../types';

interface CreateServerModalProps {
  maxHeapMb: number;
  onCreated: (server: ServerView) => void;
  onClose: () => void;
}

function getRecommendedRamLabel(
  software: SoftwareId,
  bedrock: boolean
): string {
  if (bedrock) return '2.5 – 4.0 GB (Paper + GeyserMC)';
  if (software === 'forge' || software === 'neoforge') return '4.0 – 6.0 GB (Modpacks)';
  if (software === 'fabric') return '3.0 – 4.0 GB (Modded)';
  return '2.0 – 4.0 GB';
}

export function CreateServerModal({
  maxHeapMb,
  onCreated,
  onClose,
}: CreateServerModalProps) {
  const isMobile =
    typeof window !== 'undefined' &&
    (Boolean(window.McsoaAndroid?.isAndroidApp?.()) || window.innerWidth <= 820);

  const [name, setName] = useState('');
  const [software, setSoftware] = useState<SoftwareId>('paper');
  const [bedrockCrossplay, setBedrockCrossplay] = useState(false);
  const [cracked, setCracked] = useState(false);
  const [versions, setVersions] = useState<SoftwareVersion[]>([]);
  const [version, setVersion] = useState('');
  const [loadingVersions, setLoadingVersions] = useState(true);
  // Something made for this device, such as Pumpkin on old phones
  const [recommended, setRecommended] = useState<SoftwareInfo | null>(null);
  // null: as much as the device can spare
  const [memoryMb, setMemoryMb] = useState<number | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const effectiveSoftware: SoftwareId = bedrockCrossplay ? 'paper' : software;

  useEffect(() => {
    let active = true;
    setLoadingVersions(true);
    setError(null);
    api
      .listSoftwareVersions(effectiveSoftware, false)
      .then((list) => {
        if (!active) return;
        setVersions(list);
        setVersion(list[0]?.version ?? '');
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => {
        if (active) setLoadingVersions(false);
      });
    return () => {
      active = false;
    };
  }, [effectiveSoftware]);

  useEffect(() => {
    api
      .listSoftware()
      .then((catalog) => {
        const best = catalog.find((s) => s.recommended);
        if (!best) return;
        setRecommended(best);
        setSoftware(best.id);
      })
      .catch(() => {}); // The usual choices are enough
  }, []);

  const handleToggleBedrock = (checked: boolean) => {
    setBedrockCrossplay(checked);
    if (checked) {
      setSoftware('paper');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !version) return;
    setSubmitting(true);
    setError(null);
    try {
      const server = await api.createServer({
        name: name.trim(),
        software: effectiveSoftware,
        version,
        memoryMb: memoryMb ?? undefined,
        bedrockCrossplay,
        cracked,
      });
      onCreated(server);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setSubmitting(false);
    }
  };

  const recLabel = getRecommendedRamLabel(effectiveSoftware, bedrockCrossplay);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <form
        className="modal-card"
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Plus size={18} color="#34d042" />
            Create a Server
          </span>
          <button
            type="button"
            onClick={onClose}
            style={{ background: 'none', border: 'none', color: '#9ca3af' }}
          >
            <X size={20} />
          </button>
        </div>

        <div className="modal-body">
          {error && <div className="alert-error">{error}</div>}

          <div className="form-field">
            <label>Server Name</label>
            <input
              className="option-input"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Samanbest"
              required
              autoFocus
            />
          </div>

          <ConnectionCheck />

          {/* Bedrock Crossplay Toggle */}
          <label
            className="option-card"
            style={{
              cursor: 'pointer',
              borderColor: bedrockCrossplay ? '#26b832' : '#e2e7ef',
              background: bedrockCrossplay ? '#f0fdf4' : '#f8fafc',
            }}
          >
            <div style={{ flex: 1 }}>
              <div
                className="option-label"
                style={{ display: 'flex', alignItems: 'center', gap: 7 }}
              >
                <Smartphone size={15} color="#26b832" />
                Bedrock Edition Crossplay (Phone / Console / Win10)
              </div>
              <div className="option-desc">
                Selects PaperMC and automatically installs{' '}
                <strong>GeyserMC + Floodgate + ViaVersion</strong>.
              </div>
            </div>
            <input
              type="checkbox"
              checked={bedrockCrossplay}
              onChange={(e) => handleToggleBedrock(e.target.checked)}
              style={{ width: 20, height: 20, accentColor: '#26b832' }}
            />
          </label>

          {/* Cracked / TLauncher Toggle */}
          <label
            className="option-card"
            style={{
              cursor: 'pointer',
              borderColor: cracked ? '#26b832' : '#e2e7ef',
              background: cracked ? '#f0fdf4' : '#f8fafc',
            }}
          >
            <div style={{ flex: 1 }}>
              <div
                className="option-label"
                style={{ display: 'flex', alignItems: 'center', gap: 7 }}
              >
                <Unlock size={15} color="#26b832" />
                Allow Cracked / Non-Premium Players
              </div>
              <div className="option-desc">
                Enable this if you or your friends play using{' '}
                <strong>TLauncher, SKLauncher</strong>, or other offline accounts.
              </div>
            </div>
            <input
              type="checkbox"
              checked={cracked}
              onChange={(e) => setCracked(e.target.checked)}
              style={{ width: 20, height: 20, accentColor: '#26b832' }}
            />
          </label>

          <div className="form-field">
            <label>Software</label>
            <select
              className="option-select"
              value={effectiveSoftware}
              disabled={bedrockCrossplay}
              onChange={(e) => setSoftware(e.target.value as SoftwareId)}
            >
              {recommended && (
                <option value={recommended.id}>
                  {recommended.name} (★ {recommended.badge})
                </option>
              )}
              <option value="paper">
                {recommended
                  ? 'Paper (Supports plugins, but slow on this phone)'
                  : 'Paper (Best for most players — Faster Vanilla + Plugins)'}
              </option>
              <option value="vanilla">Vanilla (Official unmodded Minecraft)</option>
              <option value="fabric">Fabric (For lightweight Mods &amp; Modpacks)</option>
              <option value="neoforge">NeoForge (For modern Mods &amp; Modpacks)</option>
              <option value="forge">Forge (For classic Mods &amp; Modpacks)</option>
            </select>
          </div>

          {recommended && (
            <div className={`software-hint ${effectiveSoftware === recommended.id ? 'good' : 'slow'}`}>
              {effectiveSoftware === recommended.id
                ? recommended.description
                : `This phone is too weak for a smooth game with this choice. Starting takes minutes and new parts of the world lag. We strongly recommend ${recommended.name}.`}
            </div>
          )}

          {['forge', 'neoforge', 'fabric'].includes(effectiveSoftware) && (
            <div
              style={{
                display: 'flex',
                alignItems: 'flex-start',
                gap: 8,
                background: '#eff6ff',
                border: '1px solid #bfdbfe',
                color: '#1e40af',
                padding: '9px 12px',
                borderRadius: 7,
                fontSize: 12.5,
                lineHeight: 1.45,
                fontWeight: 500,
              }}
            >
              <Info size={16} style={{ flexShrink: 0, marginTop: 1 }} />
              <span>
                <strong>Modpack note:</strong> After creating the server, you
                can install mods or a complete Modrinth / CurseForge / .zip
                modpack in <strong>Software → Modpacks</strong> or{' '}
                <strong>Content</strong>.
              </span>
            </div>
          )}

          <div className="form-field">
            <label>Minecraft Version</label>
            {loadingVersions ? (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  fontSize: 13.5,
                  color: '#5f6670',
                  padding: '8px 0',
                }}
              >
                <Loader2 size={16} className="spin" /> Loading versions...
              </div>
            ) : (
              <select
                className="option-select"
                value={version}
                onChange={(e) => setVersion(e.target.value)}
                required
              >
                {versions.slice(0, 60).map((v) => (
                  <option key={v.version} value={v.version}>
                    {v.version}
                  </option>
                ))}
              </select>
            )}
          </div>

          {!isMobile && (
            <div className="form-field">
              <label>
                Memory (RAM): {((memoryMb ?? maxHeapMb) / 1024).toFixed(2)} GB
                {memoryMb === null && ' (automatic)'}
              </label>
              <input
                type="range"
                min={512}
                max={maxHeapMb}
                step={256}
                value={memoryMb ?? maxHeapMb}
                onChange={(e) => setMemoryMb(Number(e.target.value))}
              />
              <span style={{ fontSize: 12.5, color: '#166534', fontWeight: 700 }}>
                Recommended: {recLabel}
              </span>
              <span style={{ fontSize: 12, color: '#5f6670' }}>
                Automatic uses all memory this computer can spare. You will be
                asked to accept the Minecraft EULA on first start.
              </span>
            </div>
          )}
        </div>

        <div className="modal-footer">
          <button type="button" className="btn-outline" onClick={onClose}>
            Cancel
          </button>
          <button
            type="submit"
            className="btn-green"
            disabled={submitting || loadingVersions || !version || !name.trim()}
          >
            {submitting ? (
              <>
                <Loader2 size={15} className="spin" /> Creating...
              </>
            ) : (
              <>
                <Plus size={15} /> Create Server
              </>
            )}
          </button>
        </div>
      </form>
    </div>
  );
}
