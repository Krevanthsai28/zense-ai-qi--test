import Image from "next/image";
import constructionImg from "@/assets/flat-construction-template.png";

interface UnderConstructionProps {
  title?: string;
}

export function UnderConstruction({ title }: UnderConstructionProps) {
  return (
    <div className="flex flex-col items-center justify-center py-16 space-y-4">
      <Image
        src={constructionImg}
        alt="Under construction"
        width={700}
        className="object-contain"
      />
      {title && (
        <p className="text-lg font-semibold text-muted-foreground">{title} is coming soon</p>
      )}
    </div>
  );
}
