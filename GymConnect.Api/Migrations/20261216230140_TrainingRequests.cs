using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace GymConnect.Api.Migrations
{
    /// <inheritdoc />
    public partial class TrainingRequests : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "TrainingRequests",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uuid", nullable: false),
                    Host = table.Column<Guid>(type: "uuid", nullable: false),
                    GymId = table.Column<Guid>(type: "uuid", nullable: false),
                    Partner = table.Column<Guid>(type: "uuid", nullable: true),
                    Title = table.Column<string>(type: "text", nullable: false),
                    Start = table.Column<DateTime>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_TrainingRequests", x => x.Id);
                    table.ForeignKey(
                        name: "FK_TrainingRequests_users_Host",
                        column: x => x.Host,
                        principalTable: "users",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Cascade);
                    table.ForeignKey(
                        name: "FK_TrainingRequests_users_Partner",
                        column: x => x.Partner,
                        principalTable: "users",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateIndex(
                name: "IX_TrainingRequests_Host_Start",
                table: "TrainingRequests",
                columns: new[] { "Host", "Start" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_TrainingRequests_Partner",
                table: "TrainingRequests",
                column: "Partner");

            migrationBuilder.CreateIndex(
                name: "IX_TrainingRequests_Start",
                table: "TrainingRequests",
                column: "Start");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "TrainingRequests");
        }
    }
}
