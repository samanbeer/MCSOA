interface TransferProgressProps {
  label: string;
  done: number;
  total: number;
}

const mb = (bytes: number) => (bytes / 1048576).toFixed(bytes < 10485760 ? 1 : 0);

export function TransferProgress({ label, done, total }: TransferProgressProps) {
  const percent = total > 0 ? Math.min(100, Math.round((done / total) * 100)) : 0;
  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, fontSize: 13.5 }}>
        <strong>{label}</strong>
        <span style={{ color: '#5f6670', whiteSpace: 'nowrap' }}>
          {mb(done)} / {mb(total)} MB
        </span>
      </div>
      <div
        role="progressbar"
        aria-label={label}
        aria-valuenow={percent}
        aria-valuemin={0}
        aria-valuemax={100}
        style={{ height: 8, marginTop: 8, borderRadius: 99, background: '#e5e7eb', overflow: 'hidden' }}
      >
        <div
          style={{
            width: `${percent}%`,
            height: '100%',
            background: '#26b832',
            transition: 'width 0.4s linear',
          }}
        />
      </div>
    </div>
  );
}
