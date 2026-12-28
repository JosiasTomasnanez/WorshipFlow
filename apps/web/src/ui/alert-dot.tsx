/** Un punto que avisa algo sin interrumpir. Lo que dice lo oye quien usa un lector de pantalla. */
export const AlertDot = ({ className, children }: { className: string; children: string }) => (
  <span data-tone="careful" className={`size-2 rounded-full bg-bright ${className}`}>
    <span className="sr-only">: {children}</span>
  </span>
);
