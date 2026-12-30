import { useI18n } from '../store/useLanguageStore';

export const MAIN_CONTENT_ID = 'finerra-main-content';

export function SkipToMain() {
  const { t } = useI18n();
  return (
    <a className="erra-skip-link" href={`#${MAIN_CONTENT_ID}`} onClick={(event) => {
      const main = document.getElementById(MAIN_CONTENT_ID);
      if (!main) return;
      event.preventDefault();
      main.focus({ preventScroll: true });
      main.scrollIntoView({ block: 'start' });
    }}>
      {t.common.skipToMain}
    </a>
  );
}
