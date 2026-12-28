// 시작 화면(새 프로젝트, 열기, 최근 목록)과 작업 창 전환
import { useEffect, useRef, useState } from 'react';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { List, ListItem } from '@astryxdesign/core/List';
import { Heading, Text } from '@astryxdesign/core/Text';
import { Selector } from '@astryxdesign/core/Selector';
import { TextInput } from '@astryxdesign/core/TextInput';
import { Icon } from '@astryxdesign/core/Icon';
import { FolderOpenIcon, XMarkIcon } from '@heroicons/react/24/outline';
import { BookIcon } from './icons';
import { UpdateNotice } from './UpdateNotice';
import logoWhite from './assets/logo-white.png';
import { Workspace } from './workspace/Workspace';
import type { OpenedProject, Result } from '../electron/api';
import type { RecentEntry } from '../core/recent';
import { DEFAULT_TEMPLATE, TEMPLATES } from '../core/templates';

const api = window.inkbread;

export default function App() {
  const [project, setProject] = useState<OpenedProject | null>(null);
  const [recent, setRecent] = useState<RecentEntry[] | null>(null); // null: 아직 못 읽음
  const [name, setName] = useState('');
  const [template, setTemplate] = useState(DEFAULT_TEMPLATE);
  const [error, setError] = useState<string | null>(null);

  const refreshRecent = async () => {
    const r = await api.project.recent();
    if (r.ok) setRecent(r.value);
  };
  useEffect(() => {
    refreshRecent();
  }, []);

  const forget = async (dir: string) => {
    const r = await api.project.forgetRecent(dir);
    if (r.ok) setRecent(r.value);
    else setError(r.error);
  };

  const reveal = async (dir: string) => {
    const r = await api.project.reveal(dir);
    if (!r.ok) setError(r.error);
  };

  // 결과를 받아 열린 프로젝트로 두거나 오류를 띄운다
  const making = useRef(false); // 잇달아 눌러 폴더 고르는 창이 두 번 뜨지 않게
  const make = async () => {
    if (making.current) return;
    making.current = true;
    await run(api.project.create(name, template));
    making.current = false;
  };
  const run = async (p: Promise<Result<OpenedProject | null>>) => {
    setError(null);
    const r = await p;
    if (!r.ok) {
      setError(r.error);
      refreshRecent();
    } else if (r.value) setProject(r.value);
  };

  // 입력칸의 실행 취소 (원고는 작업 창이 맡는다)
  useEffect(
    () =>
      api.events.onMenu((command) => {
        if (document.querySelector('.workspace-frozen')) return;
        if ((command === 'undo' || command === 'redo') && document.activeElement?.matches('input, textarea')) document.execCommand(command);
      }),
    [],
  );
  // 메뉴 막대. 프로젝트가 열려 있으면 남은 글부터 저장해야 하므로 작업 창이 맡는다
  const isOpen = !!project;
  useEffect(() => {
    if (isOpen) return;
    return api.events.onMenu((command, dir) => {
      if (command === 'open-project') void run(api.project.open());
      if (command === 'open-recent' && dir) void run(api.project.openRecent(dir));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  if (project) {
    return (
      <Workspace
        key={project.session}
        opened={project}
        onClosed={() => {
          setProject(null);
          refreshRecent();
        }}
        onOpened={setProject}
        onReopen={(dir) => run(api.project.openRecent(dir))}
      />
    );
  }

  return (
    <div className="welcome">
      <aside className="welcome-brand">
        <img className="welcome-logo" src={logoWhite} alt="InkBread" />
        <div>
          <p className="welcome-tagline">한 편이 한 권이 될 때까지.</p>
          <p className="welcome-sub">장편 원고를 쓰고 정리하는 작가의 작업실</p>
        </div>
      </aside>
      <main className="welcome-main">
        <VStack gap={6} style={{ width: '100%', maxWidth: 440 }}>
          <VStack gap={1}>
            <Heading level={1}>시작하기</Heading>
            <Text color="secondary">새 원고를 시작하거나 쓰던 프로젝트를 엽니다.</Text>
          </VStack>
          <UpdateNotice />
          {error && <Banner status="error" title="하지 못했습니다" description={error} isDismissable onDismiss={() => setError(null)} />}
          <VStack gap={3}>
            <TextInput label="새 프로젝트 이름" value={name} onChange={setName} placeholder="예: 잉크 냄새" description="비워 두고 시작해도 됩니다. 나중에 바꿀 수 있습니다." />
            <Selector
              label="템플릿"
              options={TEMPLATES.map((t) => ({ value: t.id, label: t.name, description: t.description }))}
              value={template}
              onChange={setTemplate}
            />
            <HStack gap={2}>
              <Button label="새 프로젝트 만들기" variant="primary" onClick={() => void make()} />
              <Button label="프로젝트 열기" variant="secondary" onClick={() => run(api.project.open())} />
            </HStack>
          </VStack>
          <VStack gap={2}>
            <Heading level={3}>최근 프로젝트</Heading>
            {recent && (recent.length > 0 ? (
              <List>
                {recent.map((e) => (
                  <ListItem
                    key={e.dir}
                    label={e.title}
                    description={e.dir}
                    startContent={<Icon icon={BookIcon} size="sm" color="secondary" />}
                    endContent={
                      <HStack gap={1}>
                      <Button
                        label={`${e.title} 폴더에서 보기`}
                        isIconOnly
                        tooltip="폴더에서 보기"
                        icon={<Icon icon={FolderOpenIcon} size="sm" />}
                        variant="ghost"
                        size="sm"
                        onClick={(ev) => {
                          ev.stopPropagation();
                          void reveal(e.dir);
                        }}
                      />
                      <Button
                        label={`${e.title} 목록에서 빼기`}
                        isIconOnly
                        tooltip="목록에서 빼기 (파일은 그대로 있습니다)"
                        icon={<Icon icon={XMarkIcon} size="sm" />}
                        variant="ghost"
                        size="sm"
                        onClick={(ev) => {
                          ev.stopPropagation();
                          void forget(e.dir);
                        }}
                      />
                      </HStack>
                    }
                    onClick={() => run(api.project.openRecent(e.dir))}
                  />
                ))}
              </List>
            ) : (
              <p className="empty">아직 연 프로젝트가 없습니다.</p>
            ))}
          </VStack>
        </VStack>
      </main>
    </div>
  );
}
