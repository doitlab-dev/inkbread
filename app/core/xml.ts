// XML에 넣을 글자: 특수 글자를 바꾸고, XML이 받지 않는 글자(제어 문자, 짝 없는 서로게이트)는 뺀다.
// 하나라도 들어가면 워드·한글·전자책 앱이 파일 전체를 손상으로 본다
// eslint-disable-next-line no-control-regex
export const cleanXml = (text: string) => text.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]|\p{Cs}/gu, '');

export function esc(text: string): string {
  return (
    cleanXml(text)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
  );
}

export const XML_HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
