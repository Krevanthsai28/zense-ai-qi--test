import Image from "next/image";
import loadingGif from "@/assets/loading-zensar-ai.gif";

interface AgentLoadingProps {
  message: string;
  subMessage?: string;
}

export function AgentLoading({ message, subMessage }: AgentLoadingProps) {
  return (
    <div className="flex flex-col items-center justify-center py-24 space-y-5">
      <Image src={loadingGif} alt="Loading…" width={80} height={80} unoptimized />
      <div className="text-center space-y-1">
        <p className="font-medium">{message}</p>
        {subMessage && (
          <p className="text-sm text-muted-foreground">{subMessage}</p>
        )}
      </div>
    </div>
  );
}
