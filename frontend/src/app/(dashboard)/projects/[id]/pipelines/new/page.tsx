import { NewPipelineForm } from "@/modules/project/components/NewPipelineForm";

interface Props { params: Promise<{ id: string }> }

export default async function NewPipelinePage({ params }: Props) {
  const { id } = await params;
  return <NewPipelineForm projectId={id} />;
}
