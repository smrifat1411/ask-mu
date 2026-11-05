'use client';

import { useCaptureException } from '@kit/monitoring/hooks';

import { ErrorPageContent } from '~/components/error-page-content';

const ErrorPage = ({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) => {
  // Next.js attaches `digest` only to errors that originated server-side
  // (RSC, Server Action, Route Handler). Those already fired `onRequestError`
  // and were captured by the provider — skip the client report to dedup.
  useCaptureException(error.digest ? null : error);

  return (
    <div className={'flex h-screen flex-1 flex-col'}>
      <ErrorPageContent
        statusCode={'common.errorPageHeading'}
        heading={'common.genericError'}
        subtitle={'common.genericErrorSubHeading'}
        backLabel={'common.goBack'}
        reset={reset}
      />
    </div>
  );
};

export default ErrorPage;
