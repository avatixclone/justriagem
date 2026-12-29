import React from 'react';

interface JusTriagemLogoProps {
  size?: number;
  className?: string;
}

export function JusTriagemLogo({ size = 36, className = '' }: JusTriagemLogoProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      role="img"
      aria-label="Logo JusTriagem: escudo azul-marinho com balança da justiça dourada e detalhe verde-limão"
      className={className}
    >
      {/* Escudo azul-marinho */}
      <path
        d="M32 4L10 12.5V29.5C10 44.2 19.4 55.9 32 60C44.6 55.9 54 44.2 54 29.5V12.5L32 4Z"
        fill="#162947"
        stroke="#D4AF37"
        strokeWidth="2.5"
        strokeLinejoin="round"
      />
      {/* Contorno interno sutil dourado */}
      <path
        d="M32 8.5L14.5 15.4V29.3C14.5 41.4 21.9 51.1 32 54.9C42.1 51.1 49.5 41.4 49.5 29.3V15.4L32 8.5Z"
        stroke="#D4AF37"
        strokeOpacity="0.35"
        strokeWidth="1.2"
      />
      {/* Detalhe verde-limão no topo do eixo */}
      <circle cx="32" cy="17" r="3" fill="#84CC16" />
      {/* Eixo e base da balança dourada */}
      <path
        d="M32 20V44M24 44H40M20 24H44"
        stroke="#D4AF37"
        strokeWidth="2.4"
        strokeLinecap="round"
      />
      {/* Prato esquerdo */}
      <path
        d="M20 24L15.5 34.5H24.5L20 24Z"
        stroke="#D4AF37"
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
      <path
        d="M15 34.5C15 37 17.2 38.8 20 38.8C22.8 38.8 25 37 25 34.5H15Z"
        fill="#D4AF37"
      />
      {/* Prato direito */}
      <path
        d="M44 24L39.5 34.5H48.5L44 24Z"
        stroke="#D4AF37"
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
      <path
        d="M39 34.5C39 37 41.2 38.8 44 38.8C46.8 38.8 49 37 49 34.5H39Z"
        fill="#D4AF37"
      />
      {/* Selo de verificação verde-limão na base */}
      <path
        d="M28.5 48.5L31 51L36 46"
        stroke="#84CC16"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
