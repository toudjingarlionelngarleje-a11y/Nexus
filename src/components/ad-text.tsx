import { direction, type Locale } from '@/lib/catalog';
import type { AdContent } from '@/lib/domain';

export function AdText({ ad, language }: { ad: AdContent; language: Locale }) {
  return (
    <article className="ad-text" lang={language} dir={direction(language)}>
      <h3>{ad.title}</h3>
      <p className="ad-intro">{ad.intro}</p>
      <p>{ad.body}</p>
      <p className="ad-cta">{ad.cta}</p>
      {!!ad.hashtags.length && (
        <ul className="ad-tags">
          {ad.hashtags.map((tag, index) => (
            <li key={`${tag}-${index}`}>
              <bdi>#{tag}</bdi>
            </li>
          ))}
        </ul>
      )}
    </article>
  );
}
