import {
  Activity,
  Cpu,
  Gauge,
  HardDrive,
  MemoryStick,
  Server,
  Thermometer,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '../api';
import { LiveChart } from '../components/LiveChart';
import type {
  DeviceSpecs,
  ServerView,
  SystemStats,
  TelemetryPoint,
  TpsSample,
} from '../types';

interface TaskManagerPageProps {
  system: SystemStats | null;
  history: TelemetryPoint[];
  servers: ServerView[];
  selectedServer: ServerView | null;
  tpsHistories: Record<string, TpsSample[]>;
  onInitTelemetry: (
    history: TelemetryPoint[],
    tps: Record<string, TpsSample[]>
  ) => void;
}

function formatUptime(sec: number): string {
  const d = Math.floor(sec / 86400);
  const h = Math.floor((sec % 86400) / 3600);
  const m = Math.floor((sec % 3600) / 60);
  if (d > 0) return `${d}d ${h}h ${m}m`;
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m`;
}

export function TaskManagerPage({
  system,
  history,
  servers,
  selectedServer,
  tpsHistories,
  onInitTelemetry,
}: TaskManagerPageProps) {
  const [specs, setSpecs] = useState<DeviceSpecs | null>(null);
  const [tpsServerId, setTpsServerId] = useState<string>(
    selectedServer?.id ?? servers[0]?.id ?? ''
  );

  useEffect(() => {
    api
      .getTelemetry()
      .then((res) => {
        setSpecs(res.specs);
        onInitTelemetry(res.history, res.tps);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!tpsServerId && (selectedServer || servers[0])) {
      setTpsServerId(selectedServer?.id ?? servers[0].id);
    }
  }, [selectedServer, servers, tpsServerId]);

  const activeTpsServer =
    servers.find((s) => s.id === tpsServerId) ?? selectedServer ?? servers[0] ?? null;
  const tpsSamples = activeTpsServer ? tpsHistories[activeTpsServer.id] ?? [] : [];
  const latestTps =
    activeTpsServer?.tps ??
    (tpsSamples.length > 0 ? tpsSamples[tpsSamples.length - 1].tps : null);
  const latestMspt =
    activeTpsServer?.mspt ??
    (tpsSamples.length > 0 ? tpsSamples[tpsSamples.length - 1].mspt : null);

  const tpsColor =
    latestTps === null
      ? '#26b832'
      : latestTps >= 18.5
      ? '#26b832'
      : latestTps >= 14
      ? '#f59e0b'
      : '#ef4444';

  const tpsHealth =
    latestTps === null
      ? activeTpsServer?.status === 'online'
        ? 'Sampling...'
        : 'Server Offline'
      : latestTps >= 19
      ? 'Smooth (Optimal)'
      : latestTps >= 16
      ? 'Slight Load'
      : 'Lagging / Overloaded';

  const latestMemPct =
    system && system.memTotalMb > 0
      ? Math.round((system.memUsedMb / system.memTotalMb) * 100)
      : 0;
  const latestDiskPct =
    system && system.diskTotalGb > 0
      ? Math.round((system.diskUsedGb / system.diskTotalGb) * 100)
      : 0;

  return (
    <div className="page-container">
      <div className="page-header">
        <h1 className="page-title">Task Manager</h1>
        {system && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            {system.cpuTempC !== null && (
              <span
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 5,
                  background: '#1c1e21',
                  color: system.cpuTempC > 75 ? '#f87171' : '#4ade80',
                  padding: '6px 12px',
                  borderRadius: 999,
                  fontSize: 13,
                  fontWeight: 700,
                }}
              >
                <Thermometer size={14} /> {system.cpuTempC} °C
              </span>
            )}
            <span
              style={{
                background: '#1c1e21',
                color: '#e5e7eb',
                padding: '6px 12px',
                borderRadius: 999,
                fontSize: 13,
                fontWeight: 700,
              }}
            >
              Uptime: {formatUptime(system.uptimeSec)}
            </span>
          </div>
        )}
      </div>

      {/* Device Specifications Card */}
      {specs && (
        <div className="options-section" style={{ marginBottom: 20 }}>
          <div className="options-section-title">
            <Server size={18} color="#26b832" />
            Host Device Specifications
          </div>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 220px), 1fr))',
              gap: 10,
            }}
          >
            {[
              { label: 'CPU', value: `${specs.cpuModel}` },
              {
                label: 'Cores / Clock',
                value: `${specs.cpuCores} cores${
                  specs.cpuFreqMhz ? ` @ ${(specs.cpuFreqMhz / 1000).toFixed(2)} GHz` : ''
                }`,
              },
              { label: 'GPU', value: specs.gpuModel ?? 'Not exposed / Integrated' },
              {
                label: 'Memory (RAM)',
                value: `${(specs.memTotalMb / 1024).toFixed(2)} GB (${specs.memTotalMb} MB)`,
              },
              { label: 'Storage', value: `${specs.diskTotalGb} GB total` },
              { label: 'OS', value: specs.osName },
              { label: 'Kernel / Arch', value: `${specs.kernel} (${specs.arch})` },
              {
                label: 'Runtime / Java',
                value: `${specs.runtime} · Java ${specs.systemJavaVersion ?? 'auto'}`,
              },
            ].map((item) => (
              <div key={item.label} className="option-card" style={{ display: 'block' }}>
                <div
                  style={{
                    fontSize: 11.5,
                    fontWeight: 700,
                    color: '#5f6670',
                    textTransform: 'uppercase',
                    letterSpacing: '0.04em',
                  }}
                >
                  {item.label}
                </div>
                <div
                  style={{
                    fontSize: 13.5,
                    fontWeight: 700,
                    color: '#181a1d',
                    marginTop: 4,
                    wordBreak: 'break-word',
                  }}
                >
                  {item.value}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Minecraft Server TPS Graph (Full Width Featured) */}
      <div style={{ marginBottom: 16 }}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            marginBottom: 8,
            gap: 12,
            flexWrap: 'wrap',
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              fontSize: 15,
              fontWeight: 800,
            }}
          >
            <Gauge size={18} color={tpsColor} />
            Minecraft Server Performance (TPS)
            <span
              style={{
                fontSize: 12,
                padding: '3px 9px',
                borderRadius: 999,
                background: `${tpsColor}22`,
                color: tpsColor,
                fontWeight: 700,
              }}
            >
              {tpsHealth}
            </span>
          </div>

          {servers.length > 0 && (
            <select
              className="option-select"
              value={activeTpsServer?.id ?? ''}
              onChange={(e) => setTpsServerId(e.target.value)}
            >
              {servers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.status})
                </option>
              ))}
            </select>
          )}
        </div>

        <LiveChart
          title={
            activeTpsServer
              ? `${activeTpsServer.name} — Ticks Per Second (Target: 20.0)`
              : 'Minecraft TPS'
          }
          subtitle={
            latestMspt !== null
              ? `Average tick time: ${latestMspt} ms/tick (smooth if <= 50 ms) · Players: ${activeTpsServer?.playersOnline ?? 0}`
              : 'Measures server smoothness every 8 seconds while Online (20.0 TPS = 100% smooth)'
          }
          valueLabel={latestTps !== null ? `${latestTps.toFixed(1)} TPS` : '—'}
          values={tpsSamples.map((s) => s.tps)}
          min={0}
          max={20}
          unit="TPS"
          color={tpsColor}
          height={170}
          emptyText={
            activeTpsServer?.status === 'online'
              ? 'Collecting first TPS sample from server...'
              : 'Start a Minecraft server to monitor live TPS & MSPT.'
          }
        />
      </div>

      {/* Host Telemetry Charts Grid */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 340px), 1fr))',
          gap: 14,
        }}
      >
        <LiveChart
          title="CPU Usage"
          subtitle={`${system?.cpuCores ?? 0} cores · ${specs?.cpuModel ?? ''}`}
          valueLabel={`${system?.cpuPercent ?? 0}%`}
          values={history.map((p) => p.cpuPercent)}
          color="#26b832"
        />

        <LiveChart
          title="Memory (RAM)"
          subtitle={
            system
              ? `${(system.memUsedMb / 1024).toFixed(2)} / ${(system.memTotalMb / 1024).toFixed(2)} GB used`
              : ''
          }
          valueLabel={`${latestMemPct}%`}
          values={history.map((p) => p.memPercent)}
          color="#3b82f6"
        />

        <LiveChart
          title="Disk Usage"
          subtitle={
            system
              ? `${system.diskUsedGb} / ${system.diskTotalGb} GB used (${system.diskFreeGb} GB free)`
              : ''
          }
          valueLabel={`${latestDiskPct}%`}
          values={history.map((p) => p.diskPercent)}
          color="#14b8a6"
        />

        <LiveChart
          title="GPU Usage"
          subtitle={specs?.gpuModel ?? 'GPU telemetry sensor'}
          valueLabel={
            system?.gpuPercent !== null && system?.gpuPercent !== undefined
              ? `${system.gpuPercent}%`
              : 'N/A'
          }
          values={history.map((p) => p.gpuPercent)}
          color="#f59e0b"
          emptyText="GPU load sensor not exposed by this kernel/device."
        />
      </div>

      {/* Icon legend hidden check */}
      <div style={{ display: 'none' }}>
        <Activity />
        <Cpu />
        <MemoryStick />
        <HardDrive />
      </div>
    </div>
  );
}
