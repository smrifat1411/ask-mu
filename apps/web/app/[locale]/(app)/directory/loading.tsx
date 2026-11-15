import { DirectoryScreen } from './_components/directory-entries';

// The way in: the screen with its rows absent (the search stands, empty)
export default function DirectoryLoading() {
  return <DirectoryScreen waiting />;
}
