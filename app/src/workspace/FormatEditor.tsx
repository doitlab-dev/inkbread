// 내보내기 서식 디자이너: 판형·본문·제목·장면 구분을 고치고 옆에서 바로 본다
import { useEffect, useState, type ReactNode } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { NumberInput } from '@astryxdesign/core/NumberInput';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { Selector } from '@astryxdesign/core/Selector';
import { Switch } from '@astryxdesign/core/Switch';
import { Heading } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import type { Block, Inline } from '../../core/blocks';
import { LIMITS, PAGES, type ExportFormat, type HeadingStyle, type PageId } from '../../core/exportFormat';
import { blocksToHtml, formatCss } from '../../core/exportHtml';
import { localFonts } from './ViewSettingsButton';

const LEVELS = ['첫째 단', '둘째 단', '셋째 단부터'];
const LEVEL_SAMPLE = ['1부', '1장', '1절'];

const say = (text: string): Inline[] => [{ text, bold: false, italic: false }];
const para = (text: string): Block => ({ kind: 'para', inlines: say(text), quote: 0, pageBreak: false });

/** 고른 단의 제목으로 시작하는 한 쪽을 실제 판형 비율로 보여 준다 */
export function FormatPreview({ format, level = 1 }: { format: ExportFormat; level?: 0 | 1 | 2 }) {
  const page = PAGES[format.page];
  const MM = 96 / 25.4;
  const scale = 300 / (page.width * MM);
  const m = format.margin;
  const blocks: Block[] = [
    ...(format.headings[level].show ? [{ kind: 'heading', inlines: say(LEVEL_SAMPLE[level]), style: level, level: 1, quote: 0, pageBreak: false } as Block] : []),
    para('서연은 창문을 열었다. 밤새 내린 비가 골목을 적셔 놓았고, 멀리서 첫 전차가 지나가는 소리가 들렸다.'),
    para('“오늘은 다 쓸 수 있을까.”'),
    para('대답 대신 펜촉이 종이를 긁었다. 잉크 냄새가 방 안에 천천히 번졌다.'),
    { kind: 'scene', quote: 0, pageBreak: false },
    para('편지는 사흘 뒤에 왔다. 봉투에는 보낸 사람의 이름이 없었고, 소인은 바다 건너 도시의 것이었다.'),
    para('그녀는 봉투를 뜯지 않은 채 책상 위에 올려 두었다.'),
  ];
  return (
    <div className="export-preview" style={{ width: page.width * MM * scale, height: page.height * MM * scale }} aria-label="서식 미리보기" role="img">
      <style>{formatCss(format, { serif: 'var(--font-serif)', sans: "'Noto Sans KR Variable', sans-serif" }, '.export-sheet')}</style>
      <div
        className="export-sheet"
        style={{
          width: `${page.width}mm`,
          height: `${page.height}mm`,
          padding: `${m.top}mm ${m.right}mm ${m.bottom}mm ${m.left}mm`,
          fontSize: `${format.size}pt`,
          transform: `scale(${scale})`,
        }}
      >
        {/* 글자는 blocksToHtml이 모두 바꿔 적는다 */}
        <div className="export-sheet-body" dangerouslySetInnerHTML={{ __html: blocksToHtml(blocks, format) }} />
        {format.pageNumber && (
          <div className="export-sheet-number" style={{ height: `${m.bottom}mm` }}>
            7
          </div>
        )}
      </div>
    </div>
  );
}

interface Props {
  format: ExportFormat;
  canDelete: boolean;
  onChange(format: ExportFormat): void;
  onDelete(): void;
}

export function FormatEditor({ format: f, canDelete, onChange, onDelete }: Props) {
  const [level, setLevel] = useState<0 | 1 | 2>(1);
  const [confirming, setConfirming] = useState(false);
  const [fonts, setFonts] = useState<string[] | null>(null);
  useEffect(() => {
    void localFonts().then((r) => setFonts(r.fonts));
  }, []);
  const set = (patch: Partial<ExportFormat>) => onChange({ ...f, ...patch });
  const h = f.headings[level];
  const setHeading = (patch: Partial<HeadingStyle>) => set({ headings: f.headings.map((x, i) => (i === level ? { ...x, ...patch } : x)) as ExportFormat['headings'] });

  const number = (label: string, value: number, limit: { min: number; max: number }, step: number, units: string, onNumber: (v: number) => void) => (
    <NumberInput label={label} size="sm" width="100%" value={value} min={limit.min} max={limit.max} step={step} units={units} isWheelEnabled={false} onChange={onNumber} />
  );
  const fontPicker = (label: string, value: string, onFont: (v: string) => void) => (
    <Selector
      label={label}
      size="sm"
      width="100%"
      hasSearch
      isLoading={!fonts}
      value={value}
      onChange={onFont}
      options={[
        { value: '@serif', label: '명조' },
        { value: '@sans', label: '고딕' },
        ...(fonts ?? []).map((n) => ({ value: n, label: n })),
        ...(!value.startsWith('@') && !fonts?.includes(value) ? [{ value, label: value }] : []),
      ]}
    />
  );
  const section = (title: string, children: ReactNode) => (
    <VStack gap={2}>
      <Heading level={4}>{title}</Heading>
      {children}
    </VStack>
  );

  return (
    <div className="export-columns">
      <VStack gap={5}>
        <TextInput label="서식 이름" value={f.name} onChange={(name) => set({ name })} />
        {section(
          '종이',
          <>
            <Selector label="판형" size="sm" value={f.page} onChange={(v) => set({ page: v as PageId })} options={Object.entries(PAGES).map(([id, p]) => ({ value: id, label: `${p.name} (${p.width}×${p.height}mm)` }))} />
            <HStack gap={2}>
              {(
                [
                  ['위 여백', 'top'],
                  ['아래 여백', 'bottom'],
                  ['왼쪽 여백', 'left'],
                  ['오른쪽 여백', 'right'],
                ] as const
              ).map(([label, side]) => (
                <div key={side} className="export-cell">
                  {number(label, f.margin[side], LIMITS.margin, 1, 'mm', (v) => set({ margin: { ...f.margin, [side]: v } }))}
                </div>
              ))}
            </HStack>
            <Switch label="속표지 (제목과 지은이)" value={f.titlePage} onChange={(titlePage) => set({ titlePage })} />
            <Switch label="쪽번호" value={f.pageNumber} onChange={(pageNumber) => set({ pageNumber })} />
          </>,
        )}
        {section(
          '본문',
          <>
            <HStack gap={2}>
              {fontPicker('본문 글꼴', f.font, (font) => set({ font }))}
              {number('글자 크기', f.size, LIMITS.size, 0.5, 'pt', (size) => set({ size }))}
            </HStack>
            <HStack gap={2}>
              {number('줄간격', f.lineHeight, LIMITS.lineHeight, 0.05, '배', (lineHeight) => set({ lineHeight }))}
              {number('첫 줄 들여쓰기', f.indent, LIMITS.indent, 0.5, '자', (indent) => set({ indent }))}
              {number('문단 사이', f.gap, LIMITS.gap, 0.5, '줄', (gap) => set({ gap }))}
            </HStack>
            <HStack gap={2} vAlign="end">
              <SegmentedControl label="정렬" size="sm" style={{ flexShrink: 0 }} value={f.align} onChange={(v) => set({ align: v as ExportFormat['align'] })}>
                <SegmentedControlItem value="justify" label="양쪽 맞춤" />
                <SegmentedControlItem value="left" label="왼쪽 맞춤" />
              </SegmentedControl>
              <TextInput label="장면 구분 글자" size="sm" width="100%" value={f.scene} placeholder="비우면 빈 줄" onChange={(scene) => set({ scene })} />
            </HStack>
          </>,
        )}
        {section(
          '문서 제목',
          <>
            {fontPicker('제목 글꼴', f.headingFont, (headingFont) => set({ headingFont }))}
            <SegmentedControl label="바인더 단계" size="sm" value={String(level)} onChange={(v) => setLevel(Number(v) as 0 | 1 | 2)}>
              {LEVELS.map((name, i) => (
                <SegmentedControlItem key={name} value={String(i)} label={name} />
              ))}
            </SegmentedControl>
            <Switch label="제목 넣기" description="끄면 문서 사이에 장면 구분을 넣습니다." value={h.show} onChange={(show) => setHeading({ show })} />
            {h.show && (
              <>
                <Switch label="새 쪽에서 시작" value={h.newPage} onChange={(newPage) => setHeading({ newPage })} />
                <Switch label="굵게" value={h.bold} onChange={(bold) => setHeading({ bold })} />
                <HStack gap={2}>
                  {number('제목 크기', h.size, LIMITS.headingSize, 0.5, 'pt', (size) => setHeading({ size }))}
                  {number('제목 위', h.before, LIMITS.lines, 0.5, '줄', (before) => setHeading({ before }))}
                  {number('제목 아래', h.after, LIMITS.lines, 0.5, '줄', (after) => setHeading({ after }))}
                </HStack>
                <SegmentedControl label="제목 자리" size="sm" value={h.align} onChange={(v) => setHeading({ align: v as HeadingStyle['align'] })}>
                  <SegmentedControlItem value="center" label="가운데" />
                  <SegmentedControlItem value="left" label="왼쪽" />
                </SegmentedControl>
              </>
            )}
          </>,
        )}
        {canDelete && (
          <HStack>
            <Button label={confirming ? '정말 지우기' : '이 서식 지우기'} size="sm" variant="ghost" onClick={() => (confirming ? onDelete() : setConfirming(true))} />
          </HStack>
        )}
      </VStack>
      <FormatPreview format={f} level={level} />
    </div>
  );
}
