import BrandMark from './BrandMark';

interface LogoProps {
  size?: number;
  className?: string;
  /** Oculta el nombre en pantallas pequeñas (solo el símbolo). */
  compact?: boolean;
}

/** Símbolo + nombre. El nombre de la app puede cambiar: está solo aquí. */
export default function Logo({ size = 32, className = '', compact = false }: LogoProps) {
  return (
    <span className={`inline-flex items-center gap-2.5 ${className}`}>
      <BrandMark size={size} />
      <span className={`text-xl font-extrabold tracking-tight text-ink ${compact ? 'hidden sm:inline' : ''}`}>DoTask</span>
    </span>
  );
}
