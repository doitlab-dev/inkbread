// 보기 설정: 원고 화면의 글꼴·크기·줄간격·글줄 너비·첫 줄 들여쓰기. 원고 파일은 바꾸지 않는다.
import { useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { VStack } from '@astryxdesign/core/Layout';
import { Popover } from '@astryxdesign/core/Popover';
import { Text } from '@astryxdesign/core/Text';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { Selector } from '@astryxdesign/core/Selector';
import { Slider } from '@astryxdesign/core/Slider';
import { Switch } from '@astryxdesign/core/Switch';
import { cleanFontFamily, DEFAULT_VIEW, VIEW_LIMITS, type LineWidth, type ViewSettings } from '../../core/viewSettings';

interface Props {
  view: ViewSettings;
  /** 바꾸는 중(슬라이더를 끄는 동안) 화면에만 반영 */
  onPreview(patch: Partial<ViewSettings>): void;
  /** 다 바꿨을 때 저장 */
  onCommit(patch: Partial<ViewSettings>): void;
}

const DEFAULT_FONT = '';
// 글꼴 목록을 못 받을 때 쓰는 맥·윈도우 기본 한글 글꼴과 앱에 넣은 고딕
const FALLBACK_FONTS = ['AppleMyungjo', 'Apple SD Gothic Neo', 'Batang', 'Malgun Gothic', 'Noto Sans KR Variable'];

declare global {
  interface Window {
    queryLocalFonts?: () => Promise<{ family: string }[]>;
  }
}

/** 이 컴퓨터에 깔린 글꼴 이름 (가나다순). 받아 오면 기억하고, 실패하면 다음에 다시 시도한다 */
let fontCache: string[] | null = null;
export async function localFonts(): Promise<{ fonts: string[]; ok: boolean }> {
  if (fontCache) return { fonts: fontCache, ok: true };
  try {
    const list = (await window.queryLocalFonts?.()) ?? [];
    // 원고 설정에 쓸 수 없는 이름(따옴표·제어 문자 등)은 목록에서 뺀다: 골라도 적용되지 않으므로
    const families = [...new Set(list.map((f) => cleanFontFamily(f.family)))].filter((f): f is string => !!f);
    if (!families.length) return { fonts: FALLBACK_FONTS, ok: false };
    fontCache = families.sort((a, b) => a.localeCompare(b, 'ko'));
    return { fonts: fontCache, ok: true };
  } catch {
    return { fonts: FALLBACK_FONTS, ok: false };
  }
}

export function ViewSettingsButton({ view, onPreview, onCommit }: Props) {
  const [fonts, setFonts] = useState<string[] | null>(null);
  const [fontsOk, setFontsOk] = useState(false);
  // 팝오버를 열 때마다, 아직 진짜 글꼴 목록을 못 받았으면 다시 시도한다
  const loadFonts = () => {
    if (fontsOk) return;
    void localFonts().then((r) => {
      setFonts(r.fonts);
      setFontsOk(r.ok);
    });
  };
  const options = [
    { value: DEFAULT_FONT, label: '기본 (명조)' },
    ...(fonts ?? []).map((f) => ({ value: f, label: f })),
    // 고른 글꼴이 목록에 없어도(지운 글꼴 등) 지금 값은 보이게
    ...(view.fontFamily && fonts && !fonts.includes(view.fontFamily) ? [{ value: view.fontFamily, label: `${view.fontFamily} (없음)` }] : []),
  ];

  return (
    <Popover
      label="보기 설정"
      placement="below"
      alignment="end"
      width={300}
      onOpenChange={(open) => open && loadFonts()}
      content={
        <VStack gap={4}>
          <Selector
            label="글꼴"
            options={options}
            value={view.fontFamily ?? DEFAULT_FONT}
            isLoading={!fonts}
            hasSearch
            onChange={(v) => onCommit({ fontFamily: v === DEFAULT_FONT ? null : v })}
          />
          <Slider
            label="글자 크기"
            {...VIEW_LIMITS.fontSize}
            value={view.fontSize}
            valueDisplay="text"
            formatValue={(v) => `${v}px`}
            onChange={(v: number) => onPreview({ fontSize: v })}
            onChangeEnd={(v: number) => onCommit({ fontSize: v })}
          />
          <Slider
            label="줄간격"
            {...VIEW_LIMITS.lineHeight}
            value={view.lineHeight}
            valueDisplay="text"
            formatValue={(v) => v.toFixed(2)}
            onChange={(v: number) => onPreview({ lineHeight: v })}
            onChangeEnd={(v: number) => onCommit({ lineHeight: v })}
          />
          <VStack gap={1}>
            <Text type="supporting" color="secondary">글줄 너비</Text>
            <SegmentedControl label="글줄 너비" size="sm" value={view.lineWidth} onChange={(v) => onCommit({ lineWidth: v as LineWidth })}>
              <SegmentedControlItem value="narrow" label="좁게" />
              <SegmentedControlItem value="normal" label="보통" />
              <SegmentedControlItem value="wide" label="넓게" />
              <SegmentedControlItem value="full" label="창에 맞춤" />
            </SegmentedControl>
          </VStack>
          <Switch label="문단 첫 줄 들여쓰기" value={view.firstLineIndent} onChange={(v) => onCommit({ firstLineIndent: v })} />
          <Switch label="맞춤법 밑줄" value={view.spellcheck} onChange={(v) => onCommit({ spellcheck: v })} />
          <Button
            label="기본값으로"
            size="sm"
            variant="ghost"
            onClick={() => onCommit(DEFAULT_VIEW)}
          />
        </VStack>
      }
    >
      <Button label="보기" tooltip="글꼴·글자 크기·글줄 너비·맞춤법 밑줄" variant="ghost" size="sm" />
    </Popover>
  );
}
