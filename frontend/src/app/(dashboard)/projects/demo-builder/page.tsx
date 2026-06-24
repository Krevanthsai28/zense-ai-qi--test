import { DemoBuilderStudio } from "@/modules/project/components/DemoBuilderStudio";

export const metadata = {
  title: "Create Demo Pack | ZenseAI.QI",
};

export default function DemoBuilderPage() {
  return (
    <div className="container max-w-4xl mx-auto py-8 px-4">
      <DemoBuilderStudio />
    </div>
  );
}
