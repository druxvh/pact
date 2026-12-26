// The pact modules under ../src are typed for Vite; this is the part of its globals they use.
interface ImportMetaEnv {
  readonly DEV: boolean;
}
interface ImportMeta {
  readonly env: ImportMetaEnv;
}

// Vite hands an imported PNG over as its address; Next as an object. pact's engraving plates (../src/features/stylewall/plates.ts) are typed the
// Vite way, and `lib/pact.ts` puts the addresses in at run time. (The longer prefix makes this win over Next's own `*.png`.)
declare module './plates/*.png' {
  const url: string;
  export default url;
}

// ../src/lib/omnibox/types.ts names one type from lucide-react. Only the type: a host that installs just this folder's packages needn't have it.
declare module 'lucide-react' {
  export type LucideIcon = unknown;
}
