import {
  Check,
  Copy,
  Globe,
  Loader2,
  Power,
  Radio,
  Settings2,
  Square,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '../api';
import { SupportCard } from '../components/SupportCard';
import type { ServerView, TunnelInfo } from '../types';

interface TunnelsPageProps {
  server: ServerView;
  onServerUpdated: (server: ServerView) => void;
}

export function TunnelsPage({ server, onServerUpdated }: TunnelsPageProps) {
  const [info, setInfo] = useState<TunnelInfo | null>(null);
  const [subdomain, setSubdomain] = useState(server.id);
  const [relayHost, setRelayHost] = useState('relay.mcsoa.party:25565');
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [saving, setSaving] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    try {
      const res = await api.getTunnel(server.id);
      setInfo(res);
      setSubdomain(res.subdomain || server.id);
      setRelayHost(res.relayHost || 'relay.mcsoa.party:25565');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  useEffect(() => {
    void load();
  }, [server.id, server.tunnelStatus, server.publicDomain]);

  const handleSave = async (enabled: boolean) => {
    setSaving(true);
    setError(null);
    try {
      const res = await api.saveTunnel(server.id, {
        enabled,
        subdomain: subdomain.trim(),
        relayHost: relayHost.trim(),
      });
      setInfo(res);
      if (res.server) onServerUpdated(res.server);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  const liveStatus = server.tunnelStatus ?? info?.status ?? 'disconnected';
  const liveDomain = server.publicDomain ?? info?.publicDomain ?? null;
  const liveError = error ?? server.tunnelError ?? info?.error ?? null;
  const baseDomain = info?.baseDomain ?? 'mcsoa.party';
  const cleanPreview =
    subdomain
      .toLowerCase()
      .replace(/[^a-z0-9_-]/g, '')
      .replace(/^[-_]+|[-_]+$/g, '') || server.id;

  const handleCopy = () => {
    if (!liveDomain) return;
    void navigator.clipboard?.writeText(liveDomain);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <div className="page-container">
      <div className="page-header">
        <div>
          <h1 className="page-title">Public IP</h1>
          <div style={{ fontSize: 13.5, color: '#5d6673', fontWeight: 600, marginTop: 2 }}>
            Share your server worldwide with a free <strong>*.{baseDomain}</strong> domain — no port forwarding or VPN needed.
          </div>
        </div>
      </div>

      {liveError && <div className="alert-error">{liveError}</div>}

      {/* Hero Status Banner */}
      <div className="hero-card" style={{ borderRadius: 10, marginBottom: 20 }}>
        <div
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 8,
            padding: '5px 14px',
            borderRadius: 999,
            background:
              liveStatus === 'connected'
                ? 'rgba(38,184,50,0.22)'
                : liveStatus === 'connecting'
                ? 'rgba(230,145,0,0.25)'
                : 'rgba(239,68,68,0.2)',
            color:
              liveStatus === 'connected'
                ? '#4ade80'
                : liveStatus === 'connecting'
                ? '#fbbf24'
                : '#fca5a5',
            fontSize: 12.5,
            fontWeight: 700,
            marginBottom: 12,
          }}
        >
          <Radio size={14} />
          {liveStatus === 'connected'
            ? 'Active — Friends Worldwide Can Join'
            : liveStatus === 'connecting'
            ? 'Connecting to Worldwide Relay...'
            : 'Public IP is OFF (Local Wi-Fi Only)'}
        </div>

        {liveStatus === 'connected' && liveDomain ? (
          <>
            <div className="hero-address">{liveDomain}</div>
            <button className="connect-pill" onClick={handleCopy}>
              {copied ? <Check size={14} /> : <Copy size={14} />}
              {copied ? 'Copied!' : 'Copy Public Address'}
            </button>
          </>
        ) : liveStatus === 'connecting' ? (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 10,
              fontSize: 18,
              fontWeight: 700,
              color: '#fbbf24',
              margin: '8px 0 4px',
            }}
          >
            <Loader2 size={20} className="spin" />
            Activating {cleanPreview}.{baseDomain}...
          </div>
        ) : (
          <>
            <div
              style={{
                fontSize: 15,
                color: '#cbd5e1',
                maxWidth: 440,
                margin: '0 auto 16px',
                lineHeight: 1.5,
              }}
            >
              Turn on your free worldwide address so friends can join{' '}
              <strong style={{ color: '#fff' }}>
                {cleanPreview}.{baseDomain}
              </strong>{' '}
              from anywhere.
            </div>
            <button
              type="button"
              className="btn-green"
              style={{
                padding: '12px 26px',
                fontSize: 16,
                borderRadius: 999,
                boxShadow: '0 6px 20px rgba(38,184,50,0.4)',
              }}
              disabled={saving || !subdomain.trim()}
              onClick={() => void handleSave(true)}
            >
              {saving ? <Loader2 size={17} className="spin" /> : <Power size={17} />}
              Enable Free Worldwide IP
            </button>
          </>
        )}
      </div>

      {/* Subdomain Setup Form */}
      <div className="options-section">
        <div className="options-section-title">
          <Globe size={18} color="#26b832" />
          MCSOA Cloud Public Domain
        </div>

        <p style={{ fontSize: 13.5, color: '#5d6673', lineHeight: 1.55, marginBottom: 16 }}>
          Choose your custom Minecraft address below. Players anywhere in the world
          just paste <strong>{cleanPreview}.{baseDomain}</strong> into Minecraft
          Java Edition — no port number, no Tailscale, and no router configuration required.
        </p>

        <div
          style={{
            display: 'flex',
            alignItems: 'stretch',
            gap: 0,
            maxWidth: 520,
            marginBottom: 16,
          }}
        >
          <input
            className="option-input"
            style={{
              flex: 1,
              borderRadius: '7px 0 0 7px',
              borderRight: 'none',
              fontSize: 15,
              padding: '10px 12px',
            }}
            value={subdomain}
            onChange={(e) => setSubdomain(e.target.value)}
            placeholder="samots_server1"
          />
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              background: '#171a20',
              color: '#4ade80',
              fontWeight: 800,
              fontSize: 14,
              padding: '0 14px',
              borderRadius: '0 7px 7px 0',
              fontFamily: 'JetBrains Mono, monospace',
            }}
          >
            .{baseDomain}
          </div>
        </div>

        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
          <button
            className="btn-green"
            disabled={saving || !subdomain.trim()}
            onClick={() => void handleSave(true)}
          >
            {saving ? <Loader2 size={15} className="spin" /> : <Power size={15} />}
            {liveStatus === 'connected' ? 'Update & Reconnect' : 'Enable Public Domain'}
          </button>

          {(info?.enabled || liveStatus === 'connected' || liveStatus === 'connecting') && (
            <button
              className="btn-danger"
              disabled={saving}
              onClick={() => void handleSave(false)}
            >
              <Square size={13} fill="currentColor" />
              Disable Public IP
            </button>
          )}

          <button
            type="button"
            className="btn-outline"
            onClick={() => setShowAdvanced((v) => !v)}
            style={{ marginLeft: 'auto' }}
          >
            <Settings2 size={14} />
            Advanced
          </button>
        </div>

        {showAdvanced && (
          <div
            style={{
              marginTop: 16,
              paddingTop: 14,
              borderTop: '1px solid #e2e7ef',
            }}
          >
            <div className="form-field" style={{ maxWidth: 420 }}>
              <label>Relay Server Host (host:port)</label>
              <input
                className="option-input"
                value={relayHost}
                onChange={(e) => setRelayHost(e.target.value)}
                placeholder="relay.mcsoa.party:25565"
              />
              <span style={{ fontSize: 12, color: '#5d6673' }}>
                Default Frankfurt relay: <code>relay.mcsoa.party:25565</code>.
                You can also self-host <code>relay/index.mjs</code> on your own VPS.
              </span>
            </div>
          </div>
        )}
      </div>

      <SupportCard />
    </div>
  );
}
