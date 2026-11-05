import { redirect } from 'next/navigation';

import pathsConfig from '~/config/paths.config';

// NOTE: the app opens on the first useful screen. Chat can take this over in Batch 7.
export default function RootPage() {
  redirect(pathsConfig.app.notices);
}
