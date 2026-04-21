import { PipelineEdit } from "@/modules/project/components/PipelineEdit";

interface Props { params: Promise<{ id: string; pipelineId: string }> }

export default async function PipelineEditRoute({ params }: Props) {
  const { id, pipelineId } = await params;
  return <PipelineEdit projectId={id} pipelineId={pipelineId} />;
}
