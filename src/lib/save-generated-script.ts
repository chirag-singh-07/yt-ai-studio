import type { Prisma } from "@prisma/client";
import type { GeneratedScript } from "@/lib/script-engine";

export async function saveGeneratedScript(
  prisma: Prisma.TransactionClient,
  topicId: string,
  script: GeneratedScript,
  status: "REVIEW" | "SCRIPT_READY",
) {
  const sceneCount = script.scenes.length;
  const totalWeight = script.scenes.reduce(
    (sum, scene) => sum + Math.max(1, scene.text.split(/\s+/).length),
    0,
  );
  let cursor = 0;
  const sceneRecords = script.scenes.map((scene, index) => {
    const weight = Math.max(1, scene.text.split(/\s+/).length);
    const startTime = cursor;
    const remaining = sceneCount - index - 1;
    const endTime = remaining === 0
      ? script.estimatedSeconds
      : cursor + (script.estimatedSeconds * weight / totalWeight);
    cursor = endTime;
    return {
      position: index + 1,
      text: scene.text,
      startTime: Number(startTime.toFixed(2)),
      endTime: Number(endTime.toFixed(2)),
      animation: scene.animation ?? "FADE_IN",
      config: { emphasizedWords: scene.emphasizedWords ?? [] },
    };
  });

  const created = await prisma.contentScript.create({
    data: {
      topicId,
      hook: script.hook,
      narration: [
        script.narration,
        script.finalReveal,
        script.engagementQuestion,
      ].filter(Boolean).join("\n"),
      finalReveal: script.finalReveal,
      engagementQ: script.engagementQuestion,
      estimatedSeconds: script.estimatedSeconds,
      uncertainClaims: script.uncertainClaims,
      status,
      scenes: { create: sceneRecords },
    },
    include: { topic: true, scenes: { orderBy: { position: "asc" } } },
  });

  await prisma.topic.update({
    where: { id: topicId },
    data: {
      status,
      libraryStatus: "SCRIPT_GENERATED",
      allowRegeneration: false,
      errorMessage: null,
    },
  });
  return created;
}
