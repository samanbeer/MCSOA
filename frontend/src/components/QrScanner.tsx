import { useEffect, useRef } from 'react';

const SCAN_EVERY_MS = 150;
const SCAN_WIDTH = 480;

interface QrScannerProps {
  onFound: (text: string) => void;
  onError: (message: string) => void;
}

/** Browsers offer the camera only on this device itself or over HTTPS. */
export const canScan = Boolean(navigator.mediaDevices?.getUserMedia);

export function QrScanner({ onFound, onError }: QrScannerProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const handlers = useRef({ onFound, onError });
  handlers.current = { onFound, onError };

  useEffect(() => {
    let stopped = false;
    let timer = 0;
    let stream: MediaStream | null = null;

    const run = async () => {
      const [{ default: jsQR }, media] = await Promise.all([
        import('jsqr'),
        navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } }),
      ]);
      stream = media;
      const video = videoRef.current;
      if (stopped || !video) {
        media.getTracks().forEach((t) => t.stop());
        return;
      }
      video.srcObject = media;
      await video.play();
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
      const scan = () => {
        if (stopped) return;
        if (video.videoWidth > 0) {
          const scale = Math.min(1, SCAN_WIDTH / video.videoWidth);
          canvas.width = Math.round(video.videoWidth * scale);
          canvas.height = Math.round(video.videoHeight * scale);
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
          const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
          const found = jsQR(image.data, image.width, image.height);
          if (found?.data.includes('/move#')) {
            handlers.current.onFound(found.data);
            return;
          }
        }
        timer = window.setTimeout(scan, SCAN_EVERY_MS);
      };
      scan();
    };

    run().catch(() => {
      if (!stopped) {
        handlers.current.onError('The camera is not available. Type the code instead.');
      }
    });
    return () => {
      stopped = true;
      clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  return (
    <video
      ref={videoRef}
      muted
      playsInline
      aria-label="Camera"
      style={{
        width: '100%',
        maxHeight: '45vh',
        objectFit: 'cover',
        borderRadius: 8,
        background: '#121418',
      }}
    />
  );
}
