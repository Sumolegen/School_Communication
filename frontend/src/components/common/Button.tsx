import React, { useEffect, useRef, useState } from 'react';

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'accent' | 'outline' | 'danger';
  size?: 'sm' | 'md';
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ variant = 'primary', size = 'md', className = '', style, children, onClick, disabled, ...rest }, ref) => {
    const [pending, setPending] = useState(false);
    const inFlightRef = useRef(false);
    const mountedRef = useRef(true);

    useEffect(() => {
      mountedRef.current = true;
      return () => {
        mountedRef.current = false;
      };
    }, []);

    const handleClick = (e: React.MouseEvent<HTMLButtonElement>) => {
      if (disabled || inFlightRef.current) {
        e.preventDefault();
        return;
      }
      if (!onClick) return;
      const result = onClick(e) as unknown;
      if (result && typeof (result as PromiseLike<unknown>).then === 'function') {
        inFlightRef.current = true;
        setPending(true);
        Promise.resolve(result).finally(() => {
          inFlightRef.current = false;
          if (mountedRef.current) {
            setPending(false);
          }
        });
      }
    };

    const isDisabled = Boolean(disabled || pending);

    return (
      <button
        ref={ref}
        className={`btn btn-${variant} ${className}`}
        disabled={isDisabled}
        aria-busy={pending || undefined}
        onClick={onClick ? handleClick : undefined}
        style={{
          ...(size === 'sm' ? { padding: '6px 12px', fontSize: '0.82rem' } : {}),
          ...style,
        }}
        {...rest}
      >
        {children}
      </button>
    );
  },
);

Button.displayName = 'Button';
