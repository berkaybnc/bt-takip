using Agent.Service;
using Agent.Service.Services;

var builder = Host.CreateApplicationBuilder(args);
builder.Services.AddSingleton<SystemInventoryCollector>();
builder.Services.AddSingleton<AdvancedMonitoringCollector>();
builder.Services.AddHostedService<Worker>();

var host = builder.Build();
host.Run();
