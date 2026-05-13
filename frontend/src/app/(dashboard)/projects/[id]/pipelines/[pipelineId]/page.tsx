import { PipelineDetailPage } from "@/modules/project/components/PipelineDetailPage";
import { NewPipelineForm } from "@/modules/project/components/NewPipelineForm";

interface Props { params: Promise<{ id: string; pipelineId: string }> }

export default async function PipelineDetailRoute({ params }: Props) {
  const { id, pipelineId } = await params;
  // Guard: if Turbopack resolves "new" as a dynamic param, render the create form
  if (pipelineId === "new") {
    return <NewPipelineForm projectId={id} />;
  }
  return <PipelineDetailPage projectId={id} pipelineId={pipelineId} />;
}
