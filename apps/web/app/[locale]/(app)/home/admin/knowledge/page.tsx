import { notFound } from 'next/navigation';

import { getTranslations } from 'next-intl/server';

import { getSupabaseServerClient } from '@kit/supabase/server-client';

import pathsConfig from '~/config/paths.config';
import {
  isAdmin,
  loadAskMuProfile,
  loadAutoApprove,
} from '~/lib/server/ask-mu-profile';

import { AppPage } from '../../../_components/app-page';
import { KnowledgeForm } from './_components/knowledge-form';

export const generateMetadata = async () => {
  const t = await getTranslations('askMu.addKnowledge');

  return { title: t('title') };
};

// The admin teaches Ask MU from a PDF, a link or pasted text (Batch 19b)
async function KnowledgePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const profile = await loadAskMuProfile();

  if (!isAdmin(profile)) {
    notFound();
  }

  const [t, auto, sources] = await Promise.all([
    getTranslations('askMu.addKnowledge'),
    loadAutoApprove(),
    getSupabaseServerClient().rpc('ask_mu_knowledge_sources'),
  ]);

  if (sources.error) {
    throw new Error(`Sources failed: ${sources.error.code}`);
  }

  return (
    <AppPage
      backHref={pathsConfig.app.home}
      description={t('description')}
      title={t('title')}
      wide
    >
      <KnowledgeForm
        auto={auto.is_on}
        filesUrl={`${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/knowledge_files/`}
        sources={sources.data}
        startMode={(await searchParams).mode === 'text' ? 'text' : 'pdf'}
        userId={profile.account_id}
      />
    </AppPage>
  );
}

export default KnowledgePage;
