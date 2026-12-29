import React, { useMemo } from 'react';
import { buildQrMatrix } from '../utils/pix';

interface PixQrSvgProps {
  payload: string;
  size?: number;
}

export function PixQrSvg({ payload, size = 180 }: PixQrSvgProps) {
  const matrix = useMemo(() => buildQrMatrix(payload), [payload]);
  const n = matrix.length;
  const quietZone = 2;
  const viewSize = n + quietZone * 2;

  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${viewSize} ${viewSize}`}
      role="img"
      aria-label="QR Code Pix demonstrativo"
      className="bg-white rounded-xl border border-slate-200 p-2"
    >
      <rect x={0} y={0} width={viewSize} height={viewSize} fill="#FFFFFF" />
      {matrix.map((row, r) =>
        row.map((filled, c) =>
          filled ? (
            <rect
              key={`${r}-${c}`}
              x={c + quietZone}
              y={r + quietZone}
              width={1}
              height={1}
              fill="#0F172A"
            />
          ) : null
        )
      )}
    </svg>
  );
}
