import { MetadataRoute } from 'next';

import appConfig from '~/config/app.config';
import pathsConfig from '~/config/paths.config';

export default function sitemap(): MetadataRoute.Sitemap {
  const { chat, notices, admission, services, directory } = pathsConfig.app;

  return [
    {
      url: new URL(notices, appConfig.url).href,
      changeFrequency: 'hourly',
      priority: 1,
    },
    ...[chat, admission, services, directory].map((path) => ({
      url: new URL(path, appConfig.url).href,
      changeFrequency: 'weekly' as const,
      priority: 0.8,
    })),
  ];
}
