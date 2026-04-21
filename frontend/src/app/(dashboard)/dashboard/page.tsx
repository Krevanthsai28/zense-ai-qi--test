export default function DashboardPage() {
  return (
    <div className="space-y-6">
      <h2 className="text-2xl font-bold">Dashboard</h2>
      <p className="text-muted-foreground">
        Overview of your projects, pipelines, and execution metrics.
      </p>
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
        {[
          { label: "Active Projects", value: "0" },
          { label: "Pipelines", value: "0" },
          { label: "Executions", value: "0" },
          { label: "Capabilities Enabled", value: "7" },
        ].map((stat) => (
          <div
            key={stat.label}
            className="bg-card border rounded-xl p-6 text-center"
          >
            <p className="text-3xl font-bold text-primary">{stat.value}</p>
            <p className="text-sm text-muted-foreground mt-1">{stat.label}</p>
          </div>
        ))}
      </div>
    </div>
  );
}
