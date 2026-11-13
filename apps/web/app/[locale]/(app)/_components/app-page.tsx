import { AppBar } from './app-bar';
import { PageMotion } from './page-motion';

/** A screen with the plain app bar: its title on top, the content in one column below. */
export function AppPage({
  title,
  description,
  backHref,
  actions,
  tabs,
  wide,
  children,
}: React.PropsWithChildren<{
  title: React.ReactNode;
  description?: React.ReactNode;
  backHref?: string;
  actions?: React.ReactNode;
  tabs?: React.ReactNode;
  // Two columns on a laptop, such as a form beside its result
  wide?: boolean;
}>) {
  return (
    <PageMotion>
      <AppBar backHref={backHref} title={title}>
        {actions}
      </AppBar>

      {tabs}

      <div
        className={`mx-auto flex w-full ${wide ? 'max-w-[1200px]' : 'max-w-[760px]'} flex-col gap-3.5 p-4 md:px-8 md:py-6`}
      >
        {description ? (
          <p className={'text-ink-muted text-sm leading-[22px]'}>
            {description}
          </p>
        ) : null}

        {children}
      </div>
    </PageMotion>
  );
}
