import type { InkBreadApi } from '../electron/api';

declare global {
  interface Window {
    inkbread: InkBreadApi;
  }
}
