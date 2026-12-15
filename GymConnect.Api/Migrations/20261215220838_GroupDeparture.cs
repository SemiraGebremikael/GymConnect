using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace GymConnect.Api.Migrations
{
    /// <inheritdoc />
    public partial class GroupDeparture : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<bool>(
                name: "IsDeparture",
                table: "Posts",
                type: "boolean",
                nullable: false,
                defaultValue: false);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "IsDeparture",
                table: "Posts");
        }
    }
}
