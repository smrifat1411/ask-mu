import { getTranslations } from 'next-intl/server';

import { Chat } from '../(app)/chat/_components/chat';

export const generateMetadata = async () => {
  const t = await getTranslations('askMu.chat');

  // The widget's copy of the chat; search engines keep /chat
  return { title: t('title'), robots: { index: false } };
};

/**
 * The chat alone, for the widget (public/assets/widget.js) on another site. Outside the
 * app's layout, so no tab bar; the proxy lets only the sites in EMBED_ORIGINS frame it.
 */
export default function EmbedPage() {
  return <Chat embedded />;
}
