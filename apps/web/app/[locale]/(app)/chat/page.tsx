import { Viewport } from 'next';

import { getTranslations } from 'next-intl/server';

import { PageMotion } from '../_components/page-motion';
import { Chat } from './_components/chat';

export const generateMetadata = async () => {
  const t = await getTranslations('askMu.chat');

  return { title: t('title'), description: t('tagline') };
};

// Chrome on Android then shrinks the page for the keyboard, so the input stays above it
export const viewport: Viewport = { interactiveWidget: 'resizes-content' };

export default function ChatPage() {
  return (
    <PageMotion>
      <Chat />
    </PageMotion>
  );
}
