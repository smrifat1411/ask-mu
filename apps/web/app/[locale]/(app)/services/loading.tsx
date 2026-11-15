import { ContentScreen } from '../admission/_components/content-sections';

// The way in: the screen with its rows absent (the chips stand, none chosen yet)
export default function ServicesLoading() {
  return <ContentScreen kind={'service'} waiting />;
}
