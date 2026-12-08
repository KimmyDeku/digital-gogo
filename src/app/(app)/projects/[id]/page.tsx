import { ProjectView } from "@/components/views/ProjectsView";
export const metadata = { title: "Project · Digital Gogo" };
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <ProjectView id={id} />;
}
