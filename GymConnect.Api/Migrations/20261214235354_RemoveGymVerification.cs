using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace GymConnect.Api.Migrations
{
    /// <inheritdoc />
    public partial class RemoveGymVerification : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "GymVerified",
                table: "users");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<bool>(
                name: "GymVerified",
                table: "users",
                type: "boolean",
                nullable: false,
                defaultValue: false);
        }
    }
}
