export function AppPage({
  title,
  description,
  children,
}: React.PropsWithChildren<{
  title: React.ReactNode;
  description?: React.ReactNode;
}>) {
  return (
    <div className={'mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-8'}>
      <div className={'flex flex-col gap-1'}>
        <h1
          className={
            'text-3xl leading-tight font-bold font-stretch-semi-condensed md:text-4xl'
          }
        >
          {title}
        </h1>

        {description ? (
          <p className={'text-muted-foreground'}>{description}</p>
        ) : null}
      </div>

      {children}
    </div>
  );
}
