import React from 'react';
import { useFinerraView } from '../store/useFinerraView';
import { useI18n } from '../store/useLanguageStore';

interface PrivacyValueProps {
  children: React.ReactNode;
  className?: string;
}

export const PrivacyValue: React.FC<PrivacyValueProps> = ({
  children,
  className = '',
}) => {
  const privacyBlur = useFinerraView((s) => s.privacyBlur);
  const { t } = useI18n();

  if (privacyBlur) {
    return (
      <span className="relative">
        <span aria-hidden="true" data-numeric="true" className={`tabular-nums inline-block blur-[6px] select-none transition-[filter] duration-150 ${className}`}>{children}</span>
        <span className="sr-only">{t.common.hiddenValue}</span>
      </span>
    );
  }

  return (
    <span
      data-numeric="true"
      className={`tabular-nums transition-[filter] duration-150 ${className}`}
    >
      {children}
    </span>
  );
};
