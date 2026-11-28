/**
 * GIFs in Direct messages, the same way as in Communities: a GIF goes out as its own message whose text is nothing but a link to the GIF provider's copy
 * (never re-hosted by pact), and a message like that is drawn as the picture. `gifUrl` decides what counts — only https links to the provider's own hosts,
 * ending in .gif or .webp, with nothing else in the message — so an ordinary link stays an ordinary message.
 */
export { gifUrl, snippet } from '@/features/community/links';
