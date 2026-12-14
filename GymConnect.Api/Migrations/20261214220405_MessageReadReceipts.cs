using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace GymConnect.Api.Migrations
{
    /// <inheritdoc />
    public partial class MessageReadReceipts : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "IX_messages_receiver_id",
                table: "messages");

            migrationBuilder.AddColumn<DateTime>(
                name: "read_at",
                table: "messages",
                type: "timestamp with time zone",
                nullable: true);

            migrationBuilder.CreateIndex(
                name: "IX_messages_receiver_id_sender_id_created_at",
                table: "messages",
                columns: new[] { "receiver_id", "sender_id", "created_at" });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "IX_messages_receiver_id_sender_id_created_at",
                table: "messages");

            migrationBuilder.DropColumn(
                name: "read_at",
                table: "messages");

            migrationBuilder.CreateIndex(
                name: "IX_messages_receiver_id",
                table: "messages",
                column: "receiver_id");
        }
    }
}
