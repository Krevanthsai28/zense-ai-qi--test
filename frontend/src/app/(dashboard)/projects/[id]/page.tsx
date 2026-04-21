import { ProjectOverviewPage } from "@/modules/project/components/ProjectOverviewPage";

interface Props { params: Promise<{ id: string }> }

export default async function ProjectPage({ params }: Props) {
  const { id } = await params;
  return <ProjectOverviewPage projectId={id} />;
}
