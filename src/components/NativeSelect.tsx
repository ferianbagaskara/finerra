import type { ComponentPropsWithoutRef } from 'react';
import { ChevronDown } from 'lucide-react';

interface NativeSelectProps extends ComponentPropsWithoutRef<'select'> {
  wrapperClassName?: string;
}

/** Keep platform selection/keyboard semantics, not platform-painted bevels. */
export function NativeSelect({ wrapperClassName = '', children, ...props }: NativeSelectProps) {
  return (
    <span className={`native-select-wrap ${wrapperClassName}`}>
      <select {...props}>{children}</select>
      <ChevronDown size={16} strokeWidth={1.75} aria-hidden="true" className="native-select-arrow" />
    </span>
  );
}
