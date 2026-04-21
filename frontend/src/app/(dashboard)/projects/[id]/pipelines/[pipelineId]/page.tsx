import { PipelineDetailPage } from "@/modules/project/components/PipelineDetailPage";

interface Props { params: Promise<{ id: string; pipelineId: string }> }

export default async function PipelineDetailRoute({ params }: Props) {
  const { id, pipelineId } = await params;
  return <PipelineDetailPage projectId={id} pipelineId={pipelineId} />;
}
