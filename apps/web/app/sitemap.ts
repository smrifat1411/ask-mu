import { MetadataRoute } from 'next';

import appConfig from '~/config/app.config';
import pathsConfig from '~/config/paths.config';

export default function sitemap(): MetadataRoute.Sitemap {
  return [
    {
      url: new URL(pathsConfig.app.notices, appConfig.url).href,
      changeFrequency: 'hourly',
      priority: 1,
    },
  ];
}
