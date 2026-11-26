export function Logo({ size = 40 }: { size?: number }) {
  return <img className="logo" src="/logo.svg" width={size} height={size} alt="" aria-hidden="true" />;
}
