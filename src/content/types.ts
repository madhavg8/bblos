export interface DomCaptureResult {
  title: string;
  url: string;
  content: string;
  domSummary: {
    totalHeadings: number;
    totalLinks: number;
    totalImages: number;
    totalForms: number;
    totalButtons: number;
    totalIframes: number;
    shadowHostCount: number;
    bodyLength: number;
    textLength: number;
  };
}