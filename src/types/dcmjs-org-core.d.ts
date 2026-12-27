// @dcmjs-org/core ships without type declarations; we use one function.
declare module '@dcmjs-org/core' {
  export function registerCharacterSet(
    term: string,
    characterSet: { label?: string; createDecoder?: () => unknown; encode?: unknown },
  ): unknown;
}
