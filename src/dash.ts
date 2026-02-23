const resolveTemplate = (template: string, repId: string, num?: number) => {
  let result = template.replace("$RepresentationID$", repId);
  if (num !== undefined) {
    result = result.replace(/\$Number%(\d+)d\$/, (_, width) =>
      String(num).padStart(parseInt(width), "0"),
    );
  }
  return result;
};

const MPD_NS = "urn:mpeg:dash:schema:mpd:2011";

const parseSegmentNumbers = (
  segmentTemplate: Element,
  startNumber: number,
): number[] => {
  const numbers: number[] = [];
  let number = startNumber;
  for (const s of segmentTemplate.getElementsByTagNameNS(MPD_NS, "S")) {
    const repeat = parseInt(s.getAttribute("r") ?? "0");
    for (let i = 0; i <= repeat; i++) {
      numbers.push(number++);
    }
  }
  return numbers;
};

export const createDashPlayer = async () => {
  // 1. MPD 取得・パース
  const response = await fetch("/dash/manifest.mpd");
  const text = await response.text();
  const mpd = new DOMParser().parseFromString(text, "application/xml");

  // 2. MediaSource 作成・接続
  const mediaSource = new MediaSource();
  const video = document.getElementById("video") as HTMLVideoElement;

  if (video === null) {
    console.warn("video element not found");
    return;
  }

  video.src = URL.createObjectURL(mediaSource);

  await new Promise((resolve) =>
    mediaSource.addEventListener("sourceopen", resolve, { once: true }),
  );

  // 3. MPD をパースして SourceBuffer の情報を収集
  type BufferInfo = {
    sourceBuffer: SourceBuffer;
    initUrl: string;
    segmentNumbers: number[];
    mediaTemplate: string;
    repId: string;
  };

  const bufferInfos: BufferInfo[] = [];

  const adaptationSets = mpd.getElementsByTagNameNS(MPD_NS, "AdaptationSet");

  for (const adaptationSet of adaptationSets) {
    const representation = adaptationSet
      .getElementsByTagNameNS(MPD_NS, "Representation")
      .item(0);
    if (!representation) continue;

    const mimeType = representation.getAttribute("mimeType");
    const codecs = representation.getAttribute("codecs");
    const repId = representation.getAttribute("id");
    if (!mimeType || !codecs || repId === null) continue;

    const segmentTemplate = representation
      .getElementsByTagNameNS(MPD_NS, "SegmentTemplate")
      .item(0);
    if (!segmentTemplate) continue;

    const initTemplate = segmentTemplate.getAttribute("initialization");
    const mediaTemplate = segmentTemplate.getAttribute("media");
    const startNumber = parseInt(
      segmentTemplate.getAttribute("startNumber") ?? "1",
    );
    if (!initTemplate || !mediaTemplate) continue;

    // sourceopen 直後に全 SourceBuffer をまとめて作成する（非同期処理の前に）
    const sourceBuffer = mediaSource.addSourceBuffer(
      `${mimeType}; codecs="${codecs}"`,
    );

    bufferInfos.push({
      sourceBuffer,
      initUrl: resolveTemplate(initTemplate, repId),
      segmentNumbers: parseSegmentNumbers(segmentTemplate, startNumber),
      mediaTemplate,
      repId,
    });
  }

  // 4. 各 SourceBuffer に初期化セグメント・メディアセグメントを順次追加
  for (const {
    sourceBuffer,
    initUrl,
    segmentNumbers,
    mediaTemplate,
    repId,
  } of bufferInfos) {
    const initData = await fetch(`/dash/${initUrl}`).then((r) =>
      r.arrayBuffer(),
    );
    sourceBuffer.appendBuffer(initData);
    await new Promise((resolve) =>
      sourceBuffer.addEventListener("updateend", resolve, { once: true }),
    );

    for (const num of segmentNumbers) {
      const segUrl = resolveTemplate(mediaTemplate, repId, num);
      const data = await fetch(`/dash/${segUrl}`).then((r) => r.arrayBuffer());
      sourceBuffer.appendBuffer(data);
      await new Promise((resolve) =>
        sourceBuffer.addEventListener("updateend", resolve, { once: true }),
      );
    }
  }

  mediaSource.endOfStream();
  video.play();
};
