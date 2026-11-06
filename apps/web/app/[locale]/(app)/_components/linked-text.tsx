// The domain ends on letters, because a Banglish ending can follow an address with a hyphen
const LINKS =
  /(https?:\/\/[^\s)]*[^\s).,;:।]|[\w.+-]+@(?:[a-z0-9-]+\.)+[a-z]{2,})/i;

// Answers are plain text, so the links and emails inside them are made tappable here
export function LinkedText({ text }: { text: string }) {
  return text.split(LINKS).map((part, index) => {
    if (index % 2 === 0) {
      return part;
    }

    const isEmail = !part.startsWith('http');

    return (
      <a
        className={'underline underline-offset-4'}
        href={isEmail ? `mailto:${part}` : part}
        key={index}
        rel={'noopener noreferrer'}
        target={isEmail ? undefined : '_blank'}
      >
        {part}
      </a>
    );
  });
}
