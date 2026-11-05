import Image from 'next/image';

const DEFAULT_IMAGE_SIZE = 18;

export function OauthProviderLogoImage({
  providerId,
  width,
  height,
}: {
  providerId: string;
  width?: number;
  height?: number;
}) {
  return (
    <Image
      decoding={'async'}
      loading={'lazy'}
      src={`/images/oauth/${providerId}.webp`}
      alt={`${providerId} logo`}
      width={width ?? DEFAULT_IMAGE_SIZE}
      height={height ?? DEFAULT_IMAGE_SIZE}
    />
  );
}
