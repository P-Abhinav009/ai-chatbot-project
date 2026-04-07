import { useState } from 'react';
import { Button } from '@/components/ui/button';

type Chat = {
   id: string;
   title: string;
   messages: Message[];
   conversationId: string;
};

type Message = {
   content: string;
   role: 'user' | 'bot';
   rating?: {
      stars: number;
      feedback: string;
   };
};

type Props = {
   chats: Chat[];
   currentChatId: string | null;
   onSelectChat: (chatId: string) => void;
   onNewChat: () => void;
   onDeleteChat: (chatId: string) => void;
   onRenameChat: (chatId: string, newTitle: string) => void;
};

const ChatSidebar = ({ chats, currentChatId, onSelectChat, onNewChat, onDeleteChat, onRenameChat }: Props) => {
   const [sidebarSearch, setSidebarSearch] = useState('');
   const [editingChatId, setEditingChatId] = useState<string | null>(null);
   const [editingTitle, setEditingTitle] = useState('');

   const filteredChats = chats.filter((c) =>
      c.title.toLowerCase().includes(sidebarSearch.toLowerCase())
   );

   const startEditing = (chat: Chat) => {
      setEditingChatId(chat.id);
      setEditingTitle(chat.title);
   };

   const commitEdit = (chatId: string) => {
      const trimmed = editingTitle.trim();
      if (trimmed) onRenameChat(chatId, trimmed);
      setEditingChatId(null);
   };

   return (
      <div className="w-64 bg-gray-100 p-4 flex flex-col gap-2">
         <Button onClick={onNewChat} className="w-full">
            New Chat
         </Button>

         <input
            type="text"
            placeholder="Search chats..."
            value={sidebarSearch}
            onChange={(e) => setSidebarSearch(e.target.value)}
            className="w-full px-2 py-1 text-sm border rounded bg-white focus:outline-none focus:ring-1 focus:ring-blue-400"
         />

         <div className="flex-1 overflow-y-auto flex flex-col gap-1">
            {filteredChats.length === 0 && sidebarSearch && (
               <p className="text-xs text-gray-400 text-center mt-2">No chats found</p>
            )}
            {filteredChats.map((chat) => (
               <div
                  key={chat.id}
                  onClick={() => onSelectChat(chat.id)}
                  className={`p-2 rounded cursor-pointer flex items-center justify-between gap-2 ${
                     chat.id === currentChatId ? 'bg-blue-200' : 'hover:bg-gray-200'
                  }`}
               >
                  {editingChatId === chat.id ? (
                     <input
                        autoFocus
                        className="flex-1 text-sm bg-white border px-1 rounded"
                        value={editingTitle}
                        onChange={(e) => setEditingTitle(e.target.value)}
                        onBlur={() => commitEdit(chat.id)}
                        onKeyDown={(e) => {
                           if (e.key === 'Enter') commitEdit(chat.id);
                           if (e.key === 'Escape') setEditingChatId(null);
                        }}
                        onClick={(e) => e.stopPropagation()}
                     />
                  ) : (
                     <span
                        className="truncate flex-1 text-sm"
                        onDoubleClick={(e) => {
                           e.stopPropagation();
                           startEditing(chat);
                        }}
                        title="Double-click to rename"
                     >
                        {chat.title}
                     </span>
                  )}
                  <button
                     type="button"
                     onClick={(e) => {
                        e.stopPropagation();
                        onDeleteChat(chat.id);
                     }}
                     className="text-xs text-red-600 hover:text-red-800 shrink-0"
                     aria-label={`Delete ${chat.title}`}
                  >
                     Delete
                  </button>
               </div>
            ))}
         </div>
      </div>
   );
};

export default ChatSidebar;