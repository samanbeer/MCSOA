import { Loader2, RefreshCw, Wifi } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { api } from '../api';
import type { Connection, Ping } from '../types';

const LABEL = { good: 'Good', fair: 'Could be better', bad: 'Poor' };

const describe = (name: string, ping: Ping) =>
  `${name} ${ping.ms} ms${ping.jitter >= 10 ? `, at times ${ping.ms + ping.jitter} ms` : ''}${
    ping.lostPercent > 0 ? `, ${ping.lostPercent} % lost` : ''
  }`;

/** Ping from the device that runs the server. It informs only and never blocks anything. */
export function ConnectionCheck() {
  const [result, setResult] = useState<Connection | null>(null);
  const [failed, setFailed] = useState(false);

  const check = useCallback(() => {
    setResult(null);
    setFailed(false);
    api
      .checkConnection()
      .then(setResult)
      .catch(() => setFailed(true));
  }, []);

  useEffect(check, [check]);

  const numbers = result
    ? [
        result.router && describe('Router', result.router),
        result.internet && describe('Internet', result.internet),
      ].filter(Boolean)
    : [];

  return (
    <div className={`connection-check ${result?.rating ?? ''}`} role="status">
      {result || failed ? <Wifi size={18} /> : <Loader2 size={18} className="spin" />}
      <div>
        <strong>
          {failed
            ? 'The connection could not be checked'
            : result
            ? `Connection: ${LABEL[result.rating]}`
            : 'Checking the connection...'}
        </strong>
        {numbers.length > 0 && <small>{numbers.join(' · ')}</small>}
        {result && <p>{result.advice}</p>}
      </div>
      {(result || failed) && (
        <button type="button" onClick={check} aria-label="Check the connection again" title="Check again">
          <RefreshCw size={15} />
        </button>
      )}
    </div>
  );
}
