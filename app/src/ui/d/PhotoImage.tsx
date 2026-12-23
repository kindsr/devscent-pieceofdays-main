"use client";

import { useCallback, useEffect, useRef, useState } from "react";

type Props = { src: string; width: number; height: number; alt: string; compact?: boolean };
const RETRY_MS = [1000, 3000];

/** 비공개 사진 한 장. 실패하면 두 번 자동으로 다시 부르고, 그래도 안 되면 안내한다. compact(링크 안의 작은 이미지)는 숨기기만 한다. */
export function PhotoImage(props: Props) {
  // 주소가 바뀌면 앞 사진의 실패 횟수를 이어받지 않는다.
  return <RetryingImage key={props.src} {...props} />;
}

function RetryingImage({ src, width, height, alt, compact = false }: Props) {
  const image = useRef<HTMLImageElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const retries = useRef(0);
  const [load, setLoad] = useState(0);
  const [failed, setFailed] = useState(false);

  const onError = useCallback(() => {
    if (timer.current) return;
    const wait = RETRY_MS[retries.current];
    if (wait === undefined) {
      setFailed(true);
      return;
    }
    timer.current = setTimeout(() => {
      timer.current = null;
      // 예약이 취소될 수 있으므로 실제로 다시 부를 때 센다.
      retries.current++;
      setLoad((n) => n + 1);
    }, wait);
  }, []);

  useEffect(() => {
    // hydration 전에 끝난 실패는 error 이벤트가 다시 오지 않는다.
    if (image.current?.complete && image.current.naturalWidth === 0) onError();
    return () => {
      if (timer.current) clearTimeout(timer.current);
      timer.current = null;
    };
  }, [onError]);

  if (failed) {
    return compact ? null : (
      <div className="photo-failed">
        <p>사진을 불러오지 못했어요. 저장된 사진은 그대로예요.</p>
        <button className="text-btn" type="button" onClick={() => {
          retries.current = 0;
          setFailed(false);
          setLoad((n) => n + 1);
        }}>다시 불러오기</button>
      </div>
    );
  }
  // 비공개 경로를 공용 이미지 최적화/캐시에 보내지 않는다. key가 바뀌면 새 요소가 같은 주소를 다시 요청한다.
  // eslint-disable-next-line @next/next/no-img-element
  return <img key={load} ref={image} loading="lazy" src={src} width={width} height={height} alt={alt} onError={onError} />;
}
