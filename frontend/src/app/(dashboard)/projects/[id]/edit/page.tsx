import { ProjectEdit } from "@/modules/project/components/ProjectEdit";

interface ProjectEditPageProps {
  params: Promise<{ id: string }>;
}

export default async function ProjectEditPage({ params }: ProjectEditPageProps) {
  const { id } = await params;
  return <ProjectEdit projectId={id} />;
}
