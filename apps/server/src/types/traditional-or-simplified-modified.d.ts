declare module 'traditional-or-simplified-modified' {
  export interface DetectResult {
    inputLength: number;
    simplifiedCharacters: number;
    traditionalCharacters: number;
    detectedCharacters: number;
    detectionRate: number;
  }
  export function detect(text: string): DetectResult;
  export function isTraditional(text: string): boolean;
  export function isSimplified(text: string): boolean;
}
