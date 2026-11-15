import { ContentScreen } from './_components/content-sections';

// The way in: the screen with its rows absent (the chips stand, none chosen yet)
export default function AdmissionLoading() {
  return <ContentScreen kind={'admission'} waiting />;
}
